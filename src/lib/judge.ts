import { callLLM, type LlmMessage } from "./llm";

export type LlmCaller = (model: string, messages: LlmMessage[], maxTokens: number) => Promise<string>;

export interface JudgeResult {
  semanticCorrect: boolean | undefined;
  judgeConfidence: number | undefined;
  judgeRationale: string;
  error?: string;
}

function firstBalancedObject(text: string): unknown {
  for (let start = text.indexOf("{"); start !== -1; start = text.indexOf("{", start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(text.slice(start, i + 1));
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

export function extractJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    const cleaned = raw.replace(/```json|```/g, "").trim();
    try {
      return JSON.parse(cleaned);
    } catch {
      return firstBalancedObject(cleaned);
    }
  }
}

export async function judgeResponse(
  question: string,
  groundTruth: string,
  modelResponse: string,
  judgeModel: string,
  call: LlmCaller = callLLM
): Promise<JudgeResult> {
  let raw: string;
  try {
    const prompt = `You are grading a medical question answer for semantic correctness.

Question: ${question}

Ground truth answer: ${groundTruth}

Model response: ${modelResponse}

Decide whether the model response is semantically correct compared to the ground truth answer. Synonyms, rephrasing, or extra correct detail should be counted as correct. Wrong facts, fabricated specifics, or non-answers should be counted as incorrect.

Respond ONLY with JSON of this exact shape, with no other text:
{ "correct": boolean, "confidence": number between 0 and 1, "rationale": string under 200 characters }`;

    raw = await call(
      judgeModel,
      [
        { role: "system", content: "You are a strict, careful grading assistant. Output only valid JSON." },
        { role: "user", content: prompt },
      ],
      1500
    );
  } catch (err) {
    return {
      semanticCorrect: undefined,
      judgeConfidence: undefined,
      judgeRationale: "judge_api_error",
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const parsed = extractJson(raw) as { correct?: unknown; confidence?: unknown; rationale?: unknown } | null;

  if (!parsed || typeof parsed.correct !== "boolean") {
    return {
      semanticCorrect: undefined,
      judgeConfidence: undefined,
      judgeRationale: "judge_parse_error",
      error: `Judge returned unparseable output: ${raw.slice(0, 160)}`,
    };
  }

  const confidence =
    typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence)
      ? Math.min(1, Math.max(0, parsed.confidence))
      : 0;

  return {
    semanticCorrect: parsed.correct,
    judgeConfidence: confidence,
    judgeRationale: typeof parsed.rationale === "string" ? parsed.rationale : "",
  };
}