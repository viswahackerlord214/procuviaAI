/**
 * Centralised, validated access to environment configuration.
 * Secrets are only ever read on the server.
 *
 * AI Provider support (all via OpenAI-compatible API):
 *   1. OpenAI:          OPENAI_API_KEY, OPENAI_MODEL (default: gpt-4o-mini)
 *   2. NVIDIA Nemotron: NVIDIA_API_KEY (or OPENAI_API_KEY + OPENAI_BASE_URL=https://integrate.api.nvidia.com/v1)
 *   3. Google Gemini:   GEMINI_API_KEY (or OPENAI_API_KEY + OPENAI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/)
 */
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
};

export function isSupabaseConfigured() {
  return Boolean(env.supabaseUrl && env.supabaseAnonKey);
}

/** Server-only AI configuration with automatic detection for OpenAI, NVIDIA NIM, or Gemini. */
export function aiConfig() {
  let provider: "openai" | "nvidia" | "gemini" | "custom" | "none" = "none";
  let apiKey = process.env.OPENAI_API_KEY || "";
  let baseURL = process.env.OPENAI_BASE_URL || undefined;
  let model = process.env.OPENAI_MODEL || "";

  if (apiKey) {
    if (baseURL?.includes("nvidia.com")) {
      provider = "nvidia";
      model = process.env.NVIDIA_MODEL || process.env.OPENAI_MODEL || "nvidia/llama-3.1-nemotron-70b-instruct";
    } else if (baseURL?.includes("generativelanguage.googleapis.com")) {
      provider = "gemini";
      model = process.env.GEMINI_MODEL || process.env.OPENAI_MODEL || "gemini-3.5-flash-lite";
    } else if (baseURL) {
      provider = "custom";
      model = process.env.OPENAI_MODEL || "gpt-4o-mini";
    } else {
      provider = "openai";
      model = process.env.OPENAI_MODEL || "gpt-4o-mini";
    }
  } else if (process.env.NVIDIA_API_KEY) {
    provider = "nvidia";
    apiKey = process.env.NVIDIA_API_KEY;
    baseURL = process.env.NVIDIA_BASE_URL || "https://integrate.api.nvidia.com/v1";
    model = process.env.NVIDIA_MODEL || "nvidia/llama-3.1-nemotron-70b-instruct";
  } else if (process.env.GEMINI_API_KEY) {
    provider = "gemini";
    apiKey = process.env.GEMINI_API_KEY;
    baseURL = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai/";
    model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  }

  if (!model) model = "gpt-4o-mini";

  return {
    provider,
    apiKey,
    model,
    visionModel: process.env.OPENAI_VISION_MODEL || model,
    baseURL,
    // USD per 1M tokens, used to estimate cost per execution
    inputCostPerM: Number(process.env.OPENAI_INPUT_COST_PER_M ?? 0.15),
    outputCostPerM: Number(process.env.OPENAI_OUTPUT_COST_PER_M ?? 0.6),
    timeoutMs: Number(process.env.AI_TIMEOUT_MS ?? 60000),
    maxRetries: Math.min(3, Math.max(0, Number(process.env.AI_MAX_RETRIES ?? 1))),
  };
}

export function isAIConfigured() {
  return Boolean(process.env.OPENAI_API_KEY || process.env.NVIDIA_API_KEY || process.env.GEMINI_API_KEY);
}
