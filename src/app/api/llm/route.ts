import { guardRequest } from "@/lib/guard";
import { callProvider, ProviderError, resolveProvider } from "@/lib/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_ROLES = new Set(["system", "user", "assistant"]);
const MAX_MESSAGES = 6;
const MAX_CONTENT_LENGTH = 10000;
const DEFAULT_MAX_TOKENS = 1000;
const MAX_TOKENS_CAP = 4000;
const MAX_TEMPERATURE = 2;

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

function parseMessages(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_MESSAGES) return null;
  const parsed: ChatMessage[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const { role, content } = item as { role?: unknown; content?: unknown };
    if (typeof role !== "string" || !ALLOWED_ROLES.has(role)) return null;
    if (typeof content !== "string" || content.length === 0 || content.length > MAX_CONTENT_LENGTH) return null;
    parsed.push({ role: role as ChatMessage["role"], content });
  }
  return parsed;
}

export async function POST(request: Request) {
  const blocked = guardRequest(request);
  if (blocked) return blocked;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const { model, messages, max_tokens, temperature } = (body ?? {}) as {
    model?: unknown;
    messages?: unknown;
    max_tokens?: unknown;
    temperature?: unknown;
  };

  if (typeof model !== "string" || !resolveProvider(model)) {
    return Response.json({ error: "Unsupported model." }, { status: 400 });
  }

  const parsedMessages = parseMessages(messages);
  if (!parsedMessages) {
    return Response.json({ error: "Invalid messages payload." }, { status: 400 });
  }

  const maxTokens =
    typeof max_tokens === "number" && Number.isFinite(max_tokens) && max_tokens > 0
      ? Math.min(Math.floor(max_tokens), MAX_TOKENS_CAP)
      : DEFAULT_MAX_TOKENS;

  const parsedTemperature =
    typeof temperature === "number" && Number.isFinite(temperature) && temperature >= 0
      ? Math.min(temperature, MAX_TEMPERATURE)
      : undefined;

  try {
    const content = await callProvider(model, parsedMessages, maxTokens, parsedTemperature);
    return Response.json({ content });
  } catch (error) {
    if (error instanceof ProviderError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Unexpected server error." }, { status: 500 });
  }
}