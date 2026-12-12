export const MODEL_SYSTEM_PROMPT = "You are a concise medical expert. Answer questions accurately and briefly.";

export const MODEL_MAX_TOKENS = 3000;

export function buildPrompt(question: string, strategy: string, custom?: string): string {
  if (custom && custom.trim()) {
    return custom.includes("{question}")
      ? custom.split("{question}").join(question)
      : `${custom}\n\n${question}`;
  }
  switch (strategy) {
    case "structured":
      return `You are a highly accurate medical expert. Answer the following medical question concisely and precisely. Only provide the direct answer without elaboration.\n\nQuestion: ${question}\n\nAnswer:`;
    case "chain-of-thought":
      return `Think through this medical question step by step, then provide your final concise answer.\n\nQuestion: ${question}\n\nStep-by-step reasoning and final answer:`;
    default:
      return `Question: ${question}\n\nAnswer:`;
  }
}