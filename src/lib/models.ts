export type ProviderId = "groq" | "gemini" | "cloudflare";

export interface LiveModel {
  provider: ProviderId;
  apiModel: string;
  judgeModel: string;
}

const GEMINI_JUDGE = "gemini-3.1-flash-lite";
const GROQ_JUDGE = "openai/gpt-oss-120b";

export const LIVE_MODELS: Record<string, LiveModel> = {
  "gpt-oss-20b": { provider: "groq", apiModel: "openai/gpt-oss-20b", judgeModel: GEMINI_JUDGE },
  "gpt-oss-120b": { provider: "groq", apiModel: "openai/gpt-oss-120b", judgeModel: GEMINI_JUDGE },
  "gemini-3.1-flash-lite": { provider: "gemini", apiModel: "gemini-3.1-flash-lite", judgeModel: GROQ_JUDGE },
  "llama-3.3-70b": { provider: "cloudflare", apiModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", judgeModel: GROQ_JUDGE },
};

export function isLiveModel(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(LIVE_MODELS, id);
}