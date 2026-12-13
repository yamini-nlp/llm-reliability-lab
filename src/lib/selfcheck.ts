import { callLLM, type LlmMessage } from "./llm";
import { extractJson, type LlmCaller } from "./judge";
import type { VerifiedClaim } from "./claims";

export type SampleCaller = (
  model: string,
  messages: LlmMessage[],
  maxTokens: number,
  temperature?: number
) => Promise<string>;

export interface ClaimConsistency {
  claim: string;
  supportRate: number;
}

export interface ConsistencyCheck {
  sampleCount: number;
  claimScores: ClaimConsistency[];
  score: number | null;
  inconsistentClaims: number;
}

export interface ConsistencyOutcome {
  check?: ConsistencyCheck;
  error?: string;
}

export interface ConsistencyMetrics {
  checkedResponses: number;
  sampleCount: number;
  totalClaims: number;
  meanScore: number | null;
  inconsistentClaimRate: number | null;
  responsesFlagged: number;
  flaggedClaimsDetectedRate: number | null;
  supportedClaimsConsistentRate: number | null;
}

const SAMPLE_TEMPERATURE = 1;
const MAX_TOKENS = 2000;
const SAMPLE_CHARS = 1500;
const INCONSISTENT_BELOW = 0.5;

function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

export async function drawSamples(
  model: string,
  messages: LlmMessage[],
  maxTokens: number,
  count: number,
  call: SampleCaller = callLLM
): Promise<string[]> {
  const samples: string[] = [];
  for (let i = 0; i < count; i++) {
    try {
      samples.push(await call(model, messages, maxTokens, SAMPLE_TEMPERATURE));
    } catch {
      continue;
    }
  }
  return samples;
}

function buildConsistencyPrompt(question: string, claims: VerifiedClaim[], samples: string[]): string {
  const sampleText = samples.map((s, i) => `Sample ${i + 1}:\n${s.slice(0, SAMPLE_CHARS)}`).join("\n\n");
  const claimText = claims.map((c, i) => `${i}. ${c.claim}`).join("\n");
  return `You are checking whether independently sampled answers agree with a set of claims.

Question: ${question}

${sampleText}

Claims:
${claimText}

For each claim and each sample, decide whether that sample supports the claim, meaning it states or clearly implies it. A sample that omits the claim or says something different does not support it.

Respond ONLY with JSON of this exact shape, with no other text. "supports" must have exactly ${samples.length} booleans, one per sample in order:
{ "claims": [ { "index": number, "supports": [boolean] } ] }`;
}

export async function checkConsistency(
  question: string,
  claims: VerifiedClaim[],
  samples: string[],
  judgeModel: string,
  call: LlmCaller = callLLM
): Promise<ConsistencyOutcome> {
  if (claims.length === 0) {
    return { check: { sampleCount: samples.length, claimScores: [], score: null, inconsistentClaims: 0 } };
  }

  let raw: string;
  try {
    raw = await call(
      judgeModel,
      [
        { role: "system", content: "You are a strict, careful consistency checker. Output only valid JSON." },
        { role: "user", content: buildConsistencyPrompt(question, claims, samples) },
      ],
      MAX_TOKENS
    );
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }

  const parsed = extractJson(raw) as { claims?: unknown } | null;
  if (!parsed || !Array.isArray(parsed.claims)) {
    return { error: `Consistency checker returned unparseable output: ${raw.slice(0, 160)}` };
  }

  const rates = new Map<number, number>();
  for (const item of parsed.claims) {
    const { index, supports } = (item ?? {}) as { index?: unknown; supports?: unknown };
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= claims.length) continue;
    if (!Array.isArray(supports) || supports.length !== samples.length) continue;
    if (!supports.every((v) => typeof v === "boolean")) continue;
    rates.set(index, (supports as boolean[]).filter(Boolean).length / samples.length);
  }

  if (rates.size !== claims.length) {
    return { error: `Consistency checker scored ${rates.size} of ${claims.length} claims.` };
  }

  const claimScores = claims.map((c, i) => ({ claim: c.claim, supportRate: rates.get(i) as number }));
  const score = claimScores.reduce((n, c) => n + (1 - c.supportRate), 0) / claimScores.length;

  return {
    check: {
      sampleCount: samples.length,
      claimScores,
      score: Math.round(score * 1000) / 1000,
      inconsistentClaims: claimScores.filter((c) => c.supportRate < INCONSISTENT_BELOW).length,
    },
  };
}

export function consistencyMetrics(
  results: { claimCheck?: { claims: VerifiedClaim[] }; consistency?: ConsistencyCheck }[]
): ConsistencyMetrics | null {
  const checked = results.filter((r) => r.consistency !== undefined);
  if (checked.length === 0) return null;

  let totalClaims = 0;
  let inconsistentClaims = 0;
  let responsesFlagged = 0;
  let sampleCount = 0;
  const scores: number[] = [];
  let verifierFlagged = 0;
  let verifierFlaggedInconsistent = 0;
  let verifierSupported = 0;
  let verifierSupportedConsistent = 0;

  for (const r of checked) {
    const c = r.consistency as ConsistencyCheck;
    totalClaims += c.claimScores.length;
    inconsistentClaims += c.inconsistentClaims;
    if (c.inconsistentClaims > 0) responsesFlagged++;
    sampleCount = Math.max(sampleCount, c.sampleCount);
    if (c.score !== null) scores.push(c.score);

    const verifier = r.claimCheck?.claims;
    if (verifier && verifier.length === c.claimScores.length) {
      verifier.forEach((v, i) => {
        const inconsistent = c.claimScores[i].supportRate < INCONSISTENT_BELOW;
        if (v.verdict === "supported") {
          verifierSupported++;
          if (!inconsistent) verifierSupportedConsistent++;
        } else {
          verifierFlagged++;
          if (inconsistent) verifierFlaggedInconsistent++;
        }
      });
    }
  }

  return {
    checkedResponses: checked.length,
    sampleCount,
    totalClaims,
    meanScore: scores.length > 0 ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 1000) / 1000 : null,
    inconsistentClaimRate: percent(inconsistentClaims, totalClaims),
    responsesFlagged,
    flaggedClaimsDetectedRate: percent(verifierFlaggedInconsistent, verifierFlagged),
    supportedClaimsConsistentRate: percent(verifierSupportedConsistent, verifierSupported),
  };
}