import { LIVE_MODELS, type ProviderId } from "@/lib/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface ProviderConfig {
  baseUrl: () => string;
  baseUrlEnv: string;
  keyEnv: string;
  keyEnvAliases: string[];
  tokenParam: "max_tokens" | "max_completion_tokens";
  extra: Record<string, unknown>;
}

const PROVIDERS: Record<ProviderId, ProviderConfig> = {
  groq: {
    baseUrl: () => "https://api.groq.com/openai/v1",
    baseUrlEnv: "GROQ_BASE_URL",
    keyEnv: "GROQ_API_KEY",
    keyEnvAliases: [],
    tokenParam: "max_tokens",
    extra: { reasoning_effort: "low", include_reasoning: false },
  },
  gemini: {
    baseUrl: () => "https://generativelanguage.googleapis.com/v1beta/openai",
    baseUrlEnv: "GEMINI_BASE_URL",
    keyEnv: "GEMINI_API_KEY",
    keyEnvAliases: ["Gemini_API_Key", "GOOGLE_API_KEY"],
    tokenParam: "max_tokens",
    extra: {},
  },
  cloudflare: {
    baseUrl: () => `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID ?? ""}/ai/v1`,
    baseUrlEnv: "CLOUDFLARE_BASE_URL",
    keyEnv: "CLOUDFLARE_API_TOKEN",
    keyEnvAliases: [],
    tokenParam: "max_tokens",
    extra: {},
  },
};

const MODEL_PROVIDER = new Map<string, ProviderId>(
  Object.values(LIVE_MODELS).map((m) => [m.apiModel, m.provider])
);

const ALLOWED_ROLES = new Set(["system", "user", "assistant"]);
const MAX_MESSAGES = 6;
const MAX_CONTENT_LENGTH = 10000;
const DEFAULT_MAX_TOKENS = 1000;
const MAX_TOKENS_CAP = 4000;
const UPSTREAM_TIMEOUT_MS = 55000;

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

function upstreamMessage(data: unknown, status: number): string {
  const first = Array.isArray(data) ? data[0] : data;
  const message = (first as { error?: { message?: unknown } } | null)?.error?.message;
  return typeof message === "string" && message.length > 0
    ? message
    : `Upstream request failed with status ${status}.`;
}

function extractContent(data: unknown): string {
  const content = (data as { choices?: { message?: { content?: unknown } }[] } | null)?.choices?.[0]?.message?.content;
  if (typeof content !== "string") return "";
  return content.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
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

  const providerId = typeof model === "string" ? MODEL_PROVIDER.get(model) : undefined;
  if (typeof model !== "string" || !providerId) {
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

  const provider = PROVIDERS[providerId];
  const apiKey = [provider.keyEnv, ...provider.keyEnvAliases].map((name) => process.env[name]).find(Boolean);
  if (!apiKey) {
    return Response.json({ error: `${provider.keyEnv} is not configured on the server.` }, { status: 500 });
  }

  if (providerId === "cloudflare" && !process.env[provider.baseUrlEnv] && !process.env.CLOUDFLARE_ACCOUNT_ID) {
    return Response.json({ error: "CLOUDFLARE_ACCOUNT_ID is not configured on the server." }, { status: 500 });
  }

  const baseUrl = (process.env[provider.baseUrlEnv] || provider.baseUrl()).replace(/\/+$/, "");

  let upstream: Response;
  try {
    upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: parsedMessages,
        [provider.tokenParam]: maxTokens,
        ...provider.extra,
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? `Could not reach ${providerId}: ${error.message}` : `Could not reach ${providerId}.` },
      { status: 502 }
    );
  }

  const data: unknown = await upstream.json().catch(() => null);

  if (!upstream.ok) {
    const status = upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
    return Response.json({ error: upstreamMessage(data, upstream.status) }, { status });
  }

  const content = extractContent(data);
  if (!content) {
    return Response.json({ error: "Model returned an empty response." }, { status: 502 });
  }

  return Response.json({ content });
}