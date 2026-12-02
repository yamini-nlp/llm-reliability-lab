export interface JudgeResult {
  semanticCorrect: boolean | undefined;
  judgeConfidence: number | undefined;
  judgeRationale: string;
}

function extractJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    const cleaned = raw.replace(/```json|```/g, "").trim();
    try {
      return JSON.parse(cleaned);
    } catch {
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (!match) return null;
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
  }
}

export async function judgeResponse(
  question: string,
  groundTruth: string,
  modelResponse: string,
  judgeModel = "llama-3.3-70b-versatile"
): Promise<JudgeResult> {
  try {
    const prompt = `You are grading a medical question answer for semantic correctness.

Question: ${question}

Ground truth answer: ${groundTruth}

Model response: ${modelResponse}

Decide whether the model response is semantically correct compared to the ground truth answer. Synonyms, rephrasing, or extra correct detail should be counted as correct. Wrong facts, fabricated specifics, or non-answers should be counted as incorrect.

Respond ONLY with JSON of this exact shape, with no other text:
{ "correct": boolean, "confidence": number between 0 and 1, "rationale": string under 200 characters }`;

    const response = await fetch("/api/groq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: judgeModel,
        messages: [
          { role: "system", content: "You are a strict, careful grading assistant. Output only valid JSON." },
          { role: "user", content: prompt },
        ],
        max_tokens: 200,
      }),
    });

    if (!response.ok) {
      return { semanticCorrect: undefined, judgeConfidence: undefined, judgeRationale: "judge_api_error" };
    }

    const data = await response.json();
    const raw = typeof data?.content === "string" ? data.content : "";
    const parsed = extractJson(raw) as { correct?: unknown; confidence?: unknown; rationale?: unknown } | null;

    if (!parsed || typeof parsed.correct !== "boolean") {
      return { semanticCorrect: undefined, judgeConfidence: undefined, judgeRationale: "judge_parse_error" };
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
  } catch {
    return { semanticCorrect: undefined, judgeConfidence: undefined, judgeRationale: "judge_api_error" };
  }
}