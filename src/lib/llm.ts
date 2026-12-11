export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

const RETRY_DELAYS_MS = [3000, 8000];

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function callLLM(
  model: string,
  messages: LlmMessage[],
  maxTokens: number
): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("/api/llm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, max_tokens: maxTokens }),
    });
    const data = await res.json().catch(() => null);

    if (res.ok) {
      if (typeof data?.content === "string" && data.content.length > 0) return data.content;
      throw new Error("Model returned an empty response.");
    }

    if (res.status === 429 && attempt < RETRY_DELAYS_MS.length) {
      await sleep(RETRY_DELAYS_MS[attempt]);
      continue;
    }

    throw new Error(typeof data?.error === "string" ? data.error : `Request failed with status ${res.status}`);
  }
}