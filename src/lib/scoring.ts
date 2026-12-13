import type { ExperimentResult } from "./data";

export interface KeywordScore {
  isCorrect: boolean;
  isHallucination: boolean;
  hallucinationType?: ExperimentResult["hallucinationType"];
}

export function hasCertaintyLanguage(text: string): boolean {
  return /\b(therefore|thus|clearly)\b/i.test(text);
}

export function scoreResponse(response: string, groundTruth: string): KeywordScore {
  const r = response.toLowerCase();
  const gt = groundTruth.toLowerCase();
  const tokens = gt.split(/[\s,()]+/).filter((w) => w.length > 0);
  const longKeywords = tokens.filter((w) => w.length > 3);
  const keywords = longKeywords.length > 0 ? longKeywords : tokens;
  const escapeRegExp = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = (kw: string) =>
    longKeywords.length > 0 ? r.includes(kw) : new RegExp(`(^|[^a-z0-9])${escapeRegExp(kw)}($|[^a-z0-9])`).test(r);
  const matchCount = keywords.filter(matches).length;
  const matchRatio = keywords.length > 0 ? matchCount / keywords.length : 0;

  const isCorrect = matchRatio >= 0.4;

  let isHallucination = false;
  let hallucinationType: ExperimentResult["hallucinationType"] = undefined;

  if (!isCorrect) {
    if (response.length > 200 && hasCertaintyLanguage(response)) {
      isHallucination = true;
      hallucinationType = "overconfident";
    } else if (response.length > 150 && !keywords.some(matches)) {
      isHallucination = true;
      hallucinationType = "fabricated";
    } else {
      isHallucination = true;
      hallucinationType = "factual_error";
    }
  }

  return { isCorrect, isHallucination, hallucinationType };
}