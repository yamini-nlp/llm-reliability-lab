import type { ExperimentResult } from "./data";

export type HumanLabel = "hallucination" | "clean";

export interface DetectionMetrics {
  n: number;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  accuracy: number | null;
}

export interface NamedDetection {
  name: string;
  metrics: DetectionMetrics;
}

function ratio(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

export function detectionMetrics(
  results: ExperimentResult[],
  predict: (r: ExperimentResult) => boolean | undefined
): DetectionMetrics | null {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;

  for (const r of results) {
    if (r.humanLabel === undefined) continue;
    const predicted = predict(r);
    if (predicted === undefined) continue;
    const actual = r.humanLabel === "hallucination";
    if (predicted && actual) tp++;
    else if (predicted && !actual) fp++;
    else if (!predicted && actual) fn++;
    else tn++;
  }

  const n = tp + fp + fn + tn;
  if (n === 0) return null;

  const precisionRaw = tp + fp > 0 ? tp / (tp + fp) : null;
  const recallRaw = tp + fn > 0 ? tp / (tp + fn) : null;
  const f1Raw =
    precisionRaw !== null && recallRaw !== null && precisionRaw + recallRaw > 0
      ? (2 * precisionRaw * recallRaw) / (precisionRaw + recallRaw)
      : null;

  return {
    n,
    tp,
    fp,
    fn,
    tn,
    precision: precisionRaw === null ? null : Math.round(precisionRaw * 1000) / 10,
    recall: recallRaw === null ? null : Math.round(recallRaw * 1000) / 10,
    f1: f1Raw === null ? null : Math.round(f1Raw * 1000) / 10,
    accuracy: ratio(tp + tn, n),
  };
}

export function allDetectionMetrics(results: ExperimentResult[]): NamedDetection[] {
  const detectors: { name: string; predict: (r: ExperimentResult) => boolean | undefined }[] = [
    { name: "Claim-level flag (pipeline)", predict: (r) => r.isHallucination },
    { name: "Keyword rule (baseline)", predict: (r) => !r.isCorrect },
    { name: "SelfCheck consistency", predict: (r) => (r.consistency ? r.consistency.inconsistentClaims > 0 : undefined) },
    { name: "NLI, reference only", predict: (r) => (r.nli ? r.nli.contradiction + r.nli.neutral > 0 : undefined) },
  ];

  const out: NamedDetection[] = [];
  for (const d of detectors) {
    const metrics = detectionMetrics(results, d.predict);
    if (metrics) out.push({ name: d.name, metrics });
  }
  return out;
}

export function reviewProgress(results: ExperimentResult[]): { reviewed: number; total: number } {
  return { reviewed: results.filter((r) => r.humanLabel !== undefined).length, total: results.length };
}