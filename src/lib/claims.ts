import type { ExperimentResult } from "./data";
import { hasCertaintyLanguage, type KeywordScore } from "./scoring";
import { callLLM } from "./llm";
import { extractJson, type LlmCaller } from "./judge";

export type ClaimVerdict = "supported" | "contradicted" | "unsupported";

type HallucinationType = NonNullable<ExperimentResult["hallucinationType"]>;

export interface VerifiedClaim {
  claim: string;
  verdict: ClaimVerdict;
}

export interface ClaimCheck {
  claims: VerifiedClaim[];
  supported: number;
  contradicted: number;
  unsupported: number;
  total: number;
}

export interface ClaimCheckOutcome {
  check?: ClaimCheck;
  error?: string;
}

export interface ClaimMetrics {
  checkedResponses: number;
  totalClaims: number;
  supported: number;
  contradicted: number;
  unsupported: number;
  responsesFlagged: number;
  hallucinationRate: number | null;
  faithfulness: number | null;
  contradictionRate: number | null;
  unsupportedRate: number | null;
}

export interface HallucinationHeadline {
  rate: number;
  basis: "claims" | "responses";
}

const VERDICTS: ClaimVerdict[] = ["supported", "contradicted", "unsupported"];
const MAX_CLAIMS = 12;
const MAX_TOKENS = 3000;

function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

function summarize(claims: VerifiedClaim[]): ClaimCheck {
  return {
    claims,
    supported: claims.filter((c) => c.verdict === "supported").length,
    contradicted: claims.filter((c) => c.verdict === "contradicted").length,
    unsupported: claims.filter((c) => c.verdict === "unsupported").length,
    total: claims.length,
  };
}

function buildClaimPrompt(question: string, groundTruth: string, explanation: string, modelResponse: string): string {
  return `You are fact-checking a model's answer to a medical question.

Question: ${question}

Reference answer: ${groundTruth}

Reference explanation: ${explanation}

Model response: ${modelResponse}

Step 1. Break the model response into atomic factual claims. A claim is one self-contained statement that could be true or false. Ignore restatements of the question, hedges, greetings, and statements of opinion or advice. Use at most ${MAX_CLAIMS} claims, keeping the ones most central to answering the question. If the response contains no factual claims (for example a refusal), return an empty list.

Step 2. Label each claim:
- "supported": the reference answer or explanation states or clearly implies it, or it is established medical knowledge consistent with the reference.
- "contradicted": the reference answer or explanation conflicts with it, or it is clearly false according to established medical knowledge. The reference always takes priority over your own belief.
- "unsupported": the reference does not address it and it cannot be verified as established medical knowledge, such as invented specifics, numbers, names or studies.

Respond ONLY with JSON of this exact shape, with no other text:
{ "claims": [ { "claim": string under 200 characters, "verdict": "supported" | "contradicted" | "unsupported" } ] }`;
}

export async function verifyClaims(
  question: string,
  groundTruth: string,
  explanation: string,
  modelResponse: string,
  judgeModel: string,
  call: LlmCaller = callLLM
): Promise<ClaimCheckOutcome> {
  let raw: string;
  try {
    raw = await call(
      judgeModel,
      [
        { role: "system", content: "You are a strict, careful fact-checking assistant. Output only valid JSON." },
        { role: "user", content: buildClaimPrompt(question, groundTruth, explanation, modelResponse) },
      ],
      MAX_TOKENS
    );
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }

  const parsed = extractJson(raw) as { claims?: unknown } | null;
  if (!parsed || !Array.isArray(parsed.claims)) {
    return { error: `Claim verifier returned unparseable output: ${raw.slice(0, 160)}` };
  }

  const claims: VerifiedClaim[] = [];
  let invalidVerdicts = 0;
  for (const item of parsed.claims) {
    const { claim, verdict } = (item ?? {}) as { claim?: unknown; verdict?: unknown };
    if (typeof claim !== "string" || claim.trim().length === 0) continue;
    const normalized = typeof verdict === "string" ? verdict.trim().toLowerCase() : "";
    if (!VERDICTS.includes(normalized as ClaimVerdict)) {
      invalidVerdicts++;
      continue;
    }
    claims.push({ claim: claim.trim().slice(0, 300), verdict: normalized as ClaimVerdict });
    if (claims.length >= MAX_CLAIMS) break;
  }

  if (invalidVerdicts > 0) {
    return { error: `Claim verifier returned ${invalidVerdicts} claim(s) with an invalid verdict.` };
  }

  if (parsed.claims.length > 0 && claims.length === 0) {
    return { error: "Claim verifier returned no valid claims." };
  }

  return { check: summarize(claims) };
}

export function resolveHallucination(
  response: string,
  keyword: KeywordScore,
  check?: ClaimCheck
): { isHallucination: boolean; hallucinationType: HallucinationType | undefined } {
  if (!check) {
    return { isHallucination: keyword.isHallucination, hallucinationType: keyword.hallucinationType };
  }
  if (check.contradicted + check.unsupported === 0) {
    return { isHallucination: false, hallucinationType: undefined };
  }
  if (response.length > 200 && hasCertaintyLanguage(response)) {
    return { isHallucination: true, hallucinationType: "overconfident" };
  }
  return { isHallucination: true, hallucinationType: check.contradicted > 0 ? "factual_error" : "fabricated" };
}

export function claimMetrics(results: { claimCheck?: ClaimCheck }[]): ClaimMetrics | null {
  const checks = results.map((r) => r.claimCheck).filter((c): c is ClaimCheck => c !== undefined);
  if (checks.length === 0) return null;

  const totalClaims = checks.reduce((n, c) => n + c.total, 0);
  const supported = checks.reduce((n, c) => n + c.supported, 0);
  const contradicted = checks.reduce((n, c) => n + c.contradicted, 0);
  const unsupported = checks.reduce((n, c) => n + c.unsupported, 0);

  return {
    checkedResponses: checks.length,
    totalClaims,
    supported,
    contradicted,
    unsupported,
    responsesFlagged: checks.filter((c) => c.contradicted + c.unsupported > 0).length,
    hallucinationRate: percent(contradicted + unsupported, totalClaims),
    faithfulness: percent(supported, totalClaims),
    contradictionRate: percent(contradicted, totalClaims),
    unsupportedRate: percent(unsupported, totalClaims),
  };
}

export function hallucinationHeadline(
  results: { isHallucination: boolean; claimCheck?: ClaimCheck }[]
): HallucinationHeadline {
  const metrics = claimMetrics(results);
  if (metrics && metrics.hallucinationRate !== null) {
    return { rate: metrics.hallucinationRate, basis: "claims" };
  }
  const flagged = results.filter((r) => r.isHallucination).length;
  return { rate: percent(flagged, results.length) ?? 0, basis: "responses" };
}