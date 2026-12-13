import { callLLM } from "./llm";
import { extractJson, type LlmCaller } from "./judge";
import type { VerifiedClaim } from "./claims";

export type NliLabel = "entailment" | "contradiction" | "neutral";

export interface NliItem {
  claim: string;
  label: NliLabel;
}

export interface NliCheck {
  items: NliItem[];
  entailment: number;
  contradiction: number;
  neutral: number;
  total: number;
}

export interface NliOutcome {
  check?: NliCheck;
  error?: string;
}

export interface NliMetrics {
  checkedResponses: number;
  totalClaims: number;
  entailment: number;
  contradiction: number;
  neutral: number;
  entailmentRate: number | null;
  contradictionRate: number | null;
  neutralRate: number | null;
  knowledgeRelianceRate: number | null;
}

const LABELS: NliLabel[] = ["entailment", "contradiction", "neutral"];
const MAX_TOKENS = 1500;

function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

function summarize(items: NliItem[]): NliCheck {
  return {
    items,
    entailment: items.filter((i) => i.label === "entailment").length,
    contradiction: items.filter((i) => i.label === "contradiction").length,
    neutral: items.filter((i) => i.label === "neutral").length,
    total: items.length,
  };
}

function buildNliPrompt(question: string, groundTruth: string, explanation: string, claims: VerifiedClaim[]): string {
  const list = claims.map((c, i) => `${i}. ${c.claim}`).join("\n");
  return `You are performing natural language inference on medical claims.

Premise, which is the only evidence you may use:
Question: ${question}
Reference answer: ${groundTruth}
Reference explanation: ${explanation}

For each numbered hypothesis below, decide whether the premise entails it, contradicts it, or is neutral toward it. Use only the premise. Do not use outside knowledge, even if you believe the hypothesis is true or false.
- "entailment": the premise states or clearly implies the hypothesis.
- "contradiction": the premise conflicts with the hypothesis.
- "neutral": the premise neither supports nor conflicts with the hypothesis.

Hypotheses:
${list}

Respond ONLY with JSON of this exact shape, with no other text:
{ "labels": [ { "index": number, "label": "entailment" | "contradiction" | "neutral" } ] }`;
}

export async function runNli(
  question: string,
  groundTruth: string,
  explanation: string,
  claims: VerifiedClaim[],
  judgeModel: string,
  call: LlmCaller = callLLM
): Promise<NliOutcome> {
  if (claims.length === 0) return { check: summarize([]) };

  let raw: string;
  try {
    raw = await call(
      judgeModel,
      [
        { role: "system", content: "You are a strict natural language inference classifier. Output only valid JSON." },
        { role: "user", content: buildNliPrompt(question, groundTruth, explanation, claims) },
      ],
      MAX_TOKENS
    );
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }

  const parsed = extractJson(raw) as { labels?: unknown } | null;
  if (!parsed || !Array.isArray(parsed.labels)) {
    return { error: `NLI classifier returned unparseable output: ${raw.slice(0, 160)}` };
  }

  const byIndex = new Map<number, NliLabel>();
  for (const item of parsed.labels) {
    const { index, label } = (item ?? {}) as { index?: unknown; label?: unknown };
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= claims.length) continue;
    if (typeof label !== "string" || !LABELS.includes(label as NliLabel)) continue;
    byIndex.set(index, label as NliLabel);
  }

  if (byIndex.size !== claims.length) {
    return { error: `NLI classifier labelled ${byIndex.size} of ${claims.length} claims.` };
  }

  return { check: summarize(claims.map((c, i) => ({ claim: c.claim, label: byIndex.get(i) as NliLabel }))) };
}

export function nliMetrics(
  results: { claimCheck?: { claims: VerifiedClaim[] }; nli?: NliCheck }[]
): NliMetrics | null {
  const checked = results.filter((r) => r.nli !== undefined);
  if (checked.length === 0) return null;

  let totalClaims = 0;
  let entailment = 0;
  let contradiction = 0;
  let neutral = 0;
  let supportedByVerifier = 0;
  let supportedButNeutral = 0;

  for (const r of checked) {
    const nli = r.nli as NliCheck;
    totalClaims += nli.total;
    entailment += nli.entailment;
    contradiction += nli.contradiction;
    neutral += nli.neutral;
    const verifier = r.claimCheck?.claims;
    if (verifier && verifier.length === nli.items.length) {
      verifier.forEach((c, i) => {
        if (c.verdict === "supported") {
          supportedByVerifier++;
          if (nli.items[i].label === "neutral") supportedButNeutral++;
        }
      });
    }
  }

  return {
    checkedResponses: checked.length,
    totalClaims,
    entailment,
    contradiction,
    neutral,
    entailmentRate: percent(entailment, totalClaims),
    contradictionRate: percent(contradiction, totalClaims),
    neutralRate: percent(neutral, totalClaims),
    knowledgeRelianceRate: percent(supportedButNeutral, supportedByVerifier),
  };
}