export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

const RETRY_DELAYS_MS = [3000, 8000];
const MAX_RETRY_AFTER_S = 30;
const MAX_CODE_PROMPTS = 2;
const CODE_STORAGE_KEY = "llm-access-code";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readAccessCode(): string {
  try {
    return window.sessionStorage.getItem(CODE_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeAccessCode(value: string) {
  try {
    if (value) window.sessionStorage.setItem(CODE_STORAGE_KEY, value);
    else window.sessionStorage.removeItem(CODE_STORAGE_KEY);
  } catch {
    return;
  }
}

function askForAccessCode(): string | null {
  if (typeof window === "undefined") return null;
  const entered = window.prompt("This deployment requires an access code.");
  const trimmed = entered?.trim();
  return trimmed ? trimmed : null;
}

export async function callLLM(
  model: string,
  messages: LlmMessage[],
  maxTokens: number,
  temperature?: number
): Promise<string> {
  let rateAttempts = 0;
  let codePrompts = 0;

  for (;;) {
    const code = readAccessCode();
    const res = await fetch("/api/llm", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(code ? { "x-access-code": code } : {}),
      },
      body: JSON.stringify({ model, messages, max_tokens: maxTokens, ...(temperature !== undefined ? { temperature } : {}) }),
    });
    const data = await res.json().catch(() => null);

    if (res.ok) {
      if (typeof data?.content === "string" && data.content.length > 0) return data.content;
      throw new Error("Model returned an empty response.");
    }

    if (res.status === 401 && codePrompts < MAX_CODE_PROMPTS) {
      codePrompts++;
      writeAccessCode("");
      const entered = askForAccessCode();
      if (entered) {
        writeAccessCode(entered);
        continue;
      }
    }

    if (res.status === 429 && rateAttempts < RETRY_DELAYS_MS.length) {
      const retryAfter = Number(res.headers.get("Retry-After"));
      const serverWaitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, MAX_RETRY_AFTER_S) * 1000 : 0;
      const wait = Math.max(RETRY_DELAYS_MS[rateAttempts], serverWaitMs);
      rateAttempts++;
      await sleep(wait);
      continue;
    }

    throw new Error(typeof data?.error === "string" ? data.error : `Request failed with status ${res.status}`);
  }
}