import type { ExperimentResult } from "./data";
import { accuracyByGroup, judgeAccuracy } from "./stats";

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
  const hallucinationRate = total > 0 ? Math.round((hallucinated / total) * 100) : 0;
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

  const abstract = `This study evaluates the reliability and hallucination behavior of large language models (LLMs) on a curated medical question answering (QA) benchmark. We assess ${results[0]?.model ?? "multiple models"} using the ${results[0]?.promptStrategy ?? "selected"} prompting strategy across ${total} clinically oriented questions. Our evaluation framework measures accuracy with confidence intervals and hallucination rate, metrics critical for safe AI deployment in healthcare contexts. Response correctness is assessed using both a keyword-overlap heuristic and an LLM-as-judge semantic comparison, with agreement between the two reported as a measure of scoring validity.`;

  const findings: Finding[] = [
    {
      num: "01",
      title: `Accuracy: ${accuracy}%`,
      desc:
        accuracy >= 70
          ? `The model correctly answered ${correct} of ${total} questions, exceeding the 70% threshold considered acceptable for informational medical AI tools.`
          : `The model achieved ${accuracy}% accuracy, below the recommended threshold for medical AI deployment. Retrieval-augmented generation should be explored.`,
      tone: accuracy >= 70 ? "accent3" : "warn",
    },
    {
      num: "02",
      title: `Hallucination Rate: ${hallucinationRate}%`,
      desc: `${hallucinated} of ${total} responses contained hallucinated content. ${
        hallucinationRate <= 15
          ? "This falls within acceptable bounds for a research tool, though clinical deployment requires a rate below 5% with validation."
          : "This rate exceeds safe thresholds for clinical use. Human review of all outputs is mandatory."
      }`,
      tone: hallucinationRate <= 15 ? "accent3" : "danger",
    },
    {
      num: "03",
      title: "Accuracy by Question Phrasing",
      desc: `Precise-phrasing questions (n=${precise.n}) achieved ${precise.rate}% accuracy (${precise.lower}-${precise.upper}% CI), while ambiguous-phrasing questions (n=${ambiguous.n}) achieved ${ambiguous.rate}% accuracy (${ambiguous.lower}-${ambiguous.upper}% CI).`,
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

  const recommendations = [
    "Implement retrieval-augmented generation (RAG) to ground responses in verified medical literature",
    "Use chain-of-thought prompting for complex diagnostic or pharmacological questions",
    "Deploy response validation layers before any clinical-facing application",
    "Conduct larger-scale evaluation (500+ questions) covering rare diseases and edge cases",
    "All AI outputs in clinical contexts must be reviewed by qualified medical professionals",
  ];

  const conclusion =
    accuracy >= 70
      ? `This evaluation demonstrates that ${results[0]?.model ?? "the evaluated model"} achieves promising accuracy on structured medical QA tasks. The ${results[0]?.promptStrategy ?? "applied"} prompting strategy yielded a hallucination rate of ${hallucinationRate}%, which ${
          hallucinationRate <= 20 ? "is within research-grade acceptable bounds." : "requires mitigation before production deployment."
        } These results suggest LLMs can serve as effective first-line informational tools under appropriate human oversight, but must not replace clinical judgment.`
      : `The current evaluation highlights significant reliability limitations of ${results[0]?.model ?? "this model"} on medical QA tasks. An accuracy of ${accuracy}% and hallucination rate of ${hallucinationRate}% indicate that further development, including domain-specific fine-tuning, RAG integration, and confidence calibration, is required before deployment in any clinical context.`;

  const citation = `LLM Reliability Lab. (${new Date().getFullYear()}). Evaluating Large Language Model Reliability in Medical Question Answering. Research Prototype. Built with Next.js; models served through Groq, Gemini and Cloudflare Workers AI.`;

  return {
    total,
    correct,
    hallucinated,
    accuracy,
    hallucinationRate,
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