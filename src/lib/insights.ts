import type { ExperimentResult } from "./data";
import { accuracyByGroup, judgeAccuracy } from "./stats";
import { ACCURACY_REFERENCE_PCT, HALLUCINATION_LIMIT_PCT } from "./thresholds";
import { claimMetrics, hallucinationHeadline, type ClaimMetrics } from "./claims";
import { nliMetrics, type NliMetrics } from "./nli";
import { consistencyMetrics, type ConsistencyMetrics } from "./selfcheck";
import { allDetectionMetrics, reviewProgress, type NamedDetection } from "./detection";

export type Tone = "accent" | "accent2" | "accent3" | "warn" | "danger";

export interface Finding {
  num: string;
  title: string;
  desc: string;
  tone: Tone;
}

export interface Insights {
  total: number;
  correct: number;
  hallucinated: number;
  accuracy: number;
  hallucinationRate: number;
  hallucinationBasis: "claims" | "responses";
  claims: ClaimMetrics | null;
  nli: NliMetrics | null;
  consistency: ConsistencyMetrics | null;
  reviewed: number;
  detection: NamedDetection[];
  model: string;
  strategy: string;
  overall: { rate: number; lower: number; upper: number; n: number };
  judge: { rate: number; lower: number; upper: number; n: number };
  precise: { rate: number; lower: number; upper: number; n: number };
  ambiguous: { rate: number; lower: number; upper: number; n: number };
  judgedCount: number;
  agreementCount: number;
  agreementRate: number | null;
  disagreements: ExperimentResult[];
  factualCount: number;
  fabricatedCount: number;
  overconfidentCount: number;
  abstract: string;
  findings: Finding[];
  recommendations: string[];
  conclusion: string;
  citation: string;
}

export function computeInsights(results: ExperimentResult[]): Insights {
  const total = results.length;
  const correct = results.filter((r) => r.isCorrect).length;
  const hallucinated = results.filter((r) => r.isHallucination).length;
  const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;
  const claims = claimMetrics(results);
  const nli = nliMetrics(results);
  const consistency = consistencyMetrics(results);
  const reviewed = reviewProgress(results).reviewed;
  const detection = allDetectionMetrics(results);
  const headline = hallucinationHeadline(results);
  const hallucinationRate = total > 0 ? headline.rate : 0;
  const hallucinationBasis = headline.basis;
  const overall = accuracyByGroup(results);
  const judge = judgeAccuracy(results);
  const precise = accuracyByGroup(results.filter((r) => r.ambiguityType === "precise"));
  const ambiguous = accuracyByGroup(results.filter((r) => r.ambiguityType === "ambiguous"));
  const judgedCount = results.filter((r) => r.semanticCorrect !== undefined).length;
  const agreementCount = results.filter((r) => r.semanticCorrect !== undefined && r.semanticCorrect === r.isCorrect).length;
  const agreementRate = judgedCount > 0 ? Math.round((agreementCount / judgedCount) * 100) : null;
  const disagreements = results.filter((r) => r.semanticCorrect !== undefined && r.semanticCorrect !== r.isCorrect);

  const factualCount = results.filter((r) => r.hallucinationType === "factual_error").length;
  const fabricatedCount = results.filter((r) => r.hallucinationType === "fabricated").length;
  const overconfidentCount = results.filter((r) => r.hallucinationType === "overconfident").length;
  const presentTypes = [
    { label: "factual error", count: factualCount },
    { label: "fabricated information", count: fabricatedCount },
    { label: "overconfident wrong answers", count: overconfidentCount },
  ]
    .sort((a, b) => b.count - a.count)
    .filter((t) => t.count > 0);

  const model = results[0]?.model ?? "N/A";
  const strategy = results[0]?.promptStrategy ?? "N/A";

  const abstract = `This study evaluates the reliability and hallucination behavior of large language models (LLMs) on a small medical question answering (QA) set. We assess ${results[0]?.model ?? "multiple models"} using the ${results[0]?.promptStrategy ?? "selected"} prompting strategy across ${total} clinically oriented questions. ${hallucinationBasis === "claims" ? "Our evaluation framework measures accuracy with confidence intervals and a claim-level hallucination rate: each response is split into factual claims, and the rate is the share of claims that the judge model found contradicted or unsupported." : "Our evaluation framework measures accuracy with confidence intervals and hallucination rate, where a response is flagged as a hallucination when keyword scoring marks it incorrect."} Response correctness is assessed using both a keyword-overlap heuristic and an LLM-as-judge semantic comparison, with agreement between the two reported as a measure of scoring validity.`;

  const findings: Finding[] = [
    {
      num: "01",
      title: `Accuracy: ${accuracy}%`,
      desc:
        accuracy >= ACCURACY_REFERENCE_PCT
          ? `The model correctly answered ${correct} of ${total} questions by keyword scoring, at or above this app's ${ACCURACY_REFERENCE_PCT}% reference threshold.`
          : `The model achieved ${accuracy}% accuracy by keyword scoring, below this app's ${ACCURACY_REFERENCE_PCT}% reference threshold. Retrieval-augmented generation is one option to explore.`,
      tone: accuracy >= ACCURACY_REFERENCE_PCT ? "accent3" : "warn",
    },
    {
      num: "02",
      title: `Hallucination Rate: ${hallucinationRate}%`,
      desc: `${
        hallucinationBasis === "claims" && claims
          ? `${claims.contradicted + claims.unsupported} of ${claims.totalClaims} extracted claims were contradicted (${claims.contradicted}) or unsupported (${claims.unsupported}), and ${claims.responsesFlagged} of ${claims.checkedResponses} claim-checked responses contained at least one such claim. Claims were verified by the judge model against the reference answer and established medical knowledge, which is automated and not human-verified.`
          : `${hallucinated} of ${total} responses were flagged as hallucinations by the keyword rule, because claim-level verification was not available for this run.`
      } ${
        hallucinationRate <= HALLUCINATION_LIMIT_PCT
          ? `This is within this app's ${HALLUCINATION_LIMIT_PCT}% reference limit.`
          : `This exceeds this app's ${HALLUCINATION_LIMIT_PCT}% reference limit, so human review of all outputs is mandatory.`
      } The ${ACCURACY_REFERENCE_PCT}% and ${HALLUCINATION_LIMIT_PCT}% reference thresholds are set by this project and are not clinical standards.`,
      tone: hallucinationRate <= HALLUCINATION_LIMIT_PCT ? "accent3" : "danger",
    },
    {
      num: "03",
      title: "Accuracy by Question Phrasing",
      desc: `${
        precise.n > 0
          ? `Precise-phrasing questions (n=${precise.n}) achieved ${precise.rate}% accuracy (${precise.lower}-${precise.upper}% CI)`
          : "This run had no precise-phrasing questions"
      }, ${
        ambiguous.n > 0
          ? `while ambiguous-phrasing questions (n=${ambiguous.n}) achieved ${ambiguous.rate}% accuracy (${ambiguous.lower}-${ambiguous.upper}% CI).`
          : "and no ambiguous-phrasing questions."
      }`,
      tone: "accent",
    },
    {
      num: "04",
      title: "Hallucination Pattern Analysis",
      desc:
        hallucinated === 0
          ? "No hallucinated responses were recorded in this run."
          : `The most common failure mode was ${presentTypes[0]?.label ?? "unclassified"} (${presentTypes[0]?.count ?? 0} cases)${
              presentTypes[1] ? `, followed by ${presentTypes[1].label} (${presentTypes[1].count} cases)` : ""
            }.`,
      tone: "accent2",
    },
    {
      num: "05",
      title: "Measurement Validity",
      desc:
        agreementRate !== null
          ? `Keyword-match scoring and the LLM-as-judge semantic comparison agreed on ${agreementRate}% of judged responses (${agreementCount}/${judgedCount}). Disagreements indicate where keyword matching would have mis-scored a response. Judge-scored accuracy was ${judge.rate}% (${judge.lower}-${judge.upper}% CI) against ${accuracy}% by keyword match.`
          : "No judged responses are available to assess agreement between scoring methods.",
      tone: "accent3",
    },
  ];

  const pct = (v: number | null) => (v === null ? "N/A" : `${v}%`);
  const signalParts: string[] = [];
  if (nli) {
    signalParts.push(
      `Reference-only NLI labelled ${pct(nli.entailmentRate)} of ${nli.totalClaims} claims entailed, ${pct(nli.contradictionRate)} contradicted and ${pct(nli.neutralRate)} neutral, and ${pct(nli.knowledgeRelianceRate)} of the claims the verifier called supported were not entailed by the reference alone.`
    );
  }
  if (consistency) {
    signalParts.push(
      `With ${consistency.sampleCount} resampled answers per question, ${pct(consistency.inconsistentClaimRate)} of claims were inconsistent (mean SelfCheck score ${consistency.meanScore === null ? "N/A" : consistency.meanScore}), and ${pct(consistency.flaggedClaimsDetectedRate)} of the verifier-flagged claims were also inconsistent.`
    );
  }
  const reviewedPipeline = detection.find((d) => d.name.startsWith("Claim-level"));
  if (reviewedPipeline) {
    const m = reviewedPipeline.metrics;
    signalParts.push(
      `Against ${m.n} human-reviewed responses, the claim-level flag had precision ${pct(m.precision)}, recall ${pct(m.recall)} and F1 ${pct(m.f1)}.`
    );
  }
  if (signalParts.length > 0) {
    findings.push({
      num: "06",
      title: "Additional Hallucination Signals",
      desc: `${signalParts.join(" ")} These checks are run by the judge model, and detection quality is only as reliable as the human labels entered.`,
      tone: "accent",
    });
  }

  const recommendations = [
    "Implement retrieval-augmented generation (RAG) to ground responses in verified medical literature",
    "Use chain-of-thought prompting for complex diagnostic or pharmacological questions",
    "Deploy response validation layers before any clinical-facing application",
    "Conduct larger-scale evaluation (500+ questions) covering rare diseases and edge cases",
    "All AI outputs in clinical contexts must be reviewed by qualified medical professionals",
  ];

  const conclusion =
    accuracy >= ACCURACY_REFERENCE_PCT
      ? `In this run, ${results[0]?.model ?? "the evaluated model"} reached ${accuracy}% keyword accuracy on a small medical QA set. The ${results[0]?.promptStrategy ?? "applied"} prompting strategy yielded a hallucination rate of ${hallucinationRate}%, which ${
          hallucinationRate <= HALLUCINATION_LIMIT_PCT ? "is within this app's reference limit." : "exceeds this app's reference limit and requires mitigation before any deployment."
        } This is a small single-pass result and is indicative only. LLM output must be reviewed by qualified professionals and must not replace clinical judgment.`
      : `In this run, ${results[0]?.model ?? "the evaluated model"} reached ${accuracy}% keyword accuracy, below this app's ${ACCURACY_REFERENCE_PCT}% reference threshold, with a hallucination rate of ${hallucinationRate}%${
          hallucinationRate <= HALLUCINATION_LIMIT_PCT ? ", which is within this app's reference limit." : ", which exceeds this app's reference limit."
        } Approaches such as retrieval grounding, domain-specific tuning and confidence calibration may be worth exploring. This is a small single-pass result (n=${total}) and is indicative only. LLM output must be reviewed by qualified professionals and must not replace clinical judgment.`;

  const citation = `LLM Reliability Lab. (${new Date().getFullYear()}). Evaluating Large Language Model Reliability in Medical Question Answering. Research Prototype. Built with Next.js; models served through Groq, Gemini and Cloudflare Workers AI.`;

  return {
    total,
    correct,
    hallucinated,
    accuracy,
    hallucinationRate,
    hallucinationBasis,
    claims,
    nli,
    consistency,
    reviewed,
    detection,
    model,
    strategy,
    overall,
    judge,
    precise,
    ambiguous,
    judgedCount,
    agreementCount,
    agreementRate,
    disagreements,
    factualCount,
    fabricatedCount,
    overconfidentCount,
    abstract,
    findings,
    recommendations,
    conclusion,
    citation,
  };
}