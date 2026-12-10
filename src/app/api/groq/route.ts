import Groq from "groq-sdk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_MODELS = new Set([
  "openai/gpt-oss-20b",
  "openai/gpt-oss-120b",
]);
const ALLOWED_ROLES = new Set(["system", "user", "assistant"]);
const MAX_MESSAGES = 6;
const MAX_CONTENT_LENGTH = 10000;
const DEFAULT_MAX_TOKENS = 1000;
const MAX_TOKENS_CAP = 2000;

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

let client: Groq | null = null;

function getClient(): Groq | null {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;
  if (!client) client = new Groq({ apiKey });
  return client;
}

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
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const { model, messages, max_tokens } = (body ?? {}) as {
    model?: unknown;
    messages?: unknown;
    max_tokens?: unknown;
  };

  if (typeof model !== "string" || !ALLOWED_MODELS.has(model)) {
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

  const groq = getClient();
  if (!groq) {
    return Response.json({ error: "GROQ_API_KEY is not configured on the server." }, { status: 500 });
  }

  try {
    const completion = await groq.chat.completions.create({
      model,
      messages: parsedMessages,
      max_tokens: maxTokens,
      reasoning_effort: "low",
      include_reasoning: false,
    });

    const content = completion.choices[0]?.message?.content?.trim();

    if (!content) {
      return Response.json({ error: "Model returned an empty response." }, { status: 502 });
    }

    return Response.json({ content });
  } catch (error) {
    const status =
      error instanceof Groq.APIError && typeof error.status === "number" && error.status >= 400 && error.status < 600
        ? error.status
        : 500;
    return Response.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status }
    );
  }
}