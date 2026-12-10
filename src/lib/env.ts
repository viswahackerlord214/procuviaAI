/**
 * Centralised, validated access to environment configuration.
 * Secrets are only ever read on the server.
 *
 * AI Provider Failover Priority (all via OpenAI-compatible API):
 *   1. Primary:  NVIDIA Nemotron (NVIDIA_API_KEY, NVIDIA_MODEL)
 *   2. Fallback: Google Gemini   (GEMINI_API_KEY, GEMINI_MODEL)
 *   3. Optional: OpenAI / Custom (OPENAI_API_KEY, OPENAI_MODEL)
 */
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:4001",
};

export function isSupabaseConfigured() {
  return Boolean(env.supabaseUrl && env.supabaseAnonKey);
}

export interface AIProviderEndpoint {
  provider: "nvidia" | "gemini" | "openai" | "custom";
  apiKey: string;
  baseURL?: string;
  model: string;
  visionModel: string;
}

/**
 * Returns the ordered AI provider chain (Primary: NVIDIA Nemotron -> Fallback: Google Gemini -> OpenAI)
 * along with primary fields for UI status display.
 */
export function aiConfig() {
  const providers: AIProviderEndpoint[] = [];

  // 1. Primary: NVIDIA NIM / Nemotron
  if (process.env.NVIDIA_API_KEY) {
    const model = process.env.NVIDIA_MODEL || "nvidia/llama-3.1-nemotron-70b-instruct";
    providers.push({
      provider: "nvidia",
      apiKey: process.env.NVIDIA_API_KEY,
      baseURL: process.env.NVIDIA_BASE_URL || "https://integrate.api.nvidia.com/v1",
      model,
      visionModel: process.env.NVIDIA_VISION_MODEL || "nvidia/llama-3.2-90b-vision-instruct",
    });
  }

  // 2. Fallback: Google Gemini
  if (process.env.GEMINI_API_KEY) {
    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    providers.push({
      provider: "gemini",
      apiKey: process.env.GEMINI_API_KEY,
      baseURL: process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai/",
      model,
      visionModel: process.env.GEMINI_VISION_MODEL || model,
    });
  }

  // 3. Optional additional fallback: OpenAI or custom OpenAI-compatible endpoint
  if (process.env.OPENAI_API_KEY) {
    const baseURL = process.env.OPENAI_BASE_URL || undefined;
    if (baseURL?.includes("nvidia.com")) {
      if (!providers.some((p) => p.provider === "nvidia")) {
        const model = process.env.NVIDIA_MODEL || process.env.OPENAI_MODEL || "nvidia/llama-3.1-nemotron-70b-instruct";
        providers.unshift({
          provider: "nvidia",
          apiKey: process.env.OPENAI_API_KEY,
          baseURL,
          model,
          visionModel: process.env.OPENAI_VISION_MODEL || "nvidia/llama-3.2-90b-vision-instruct",
        });
      }
    } else if (baseURL?.includes("generativelanguage.googleapis.com")) {
      if (!providers.some((p) => p.provider === "gemini")) {
        const model = process.env.GEMINI_MODEL || process.env.OPENAI_MODEL || "gemini-3.5-flash-lite";
        providers.push({
          provider: "gemini",
          apiKey: process.env.OPENAI_API_KEY,
          baseURL,
          model,
          visionModel: process.env.OPENAI_VISION_MODEL || model,
        });
      }
    } else {
      const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
      providers.push({
        provider: baseURL ? "custom" : "openai",
        apiKey: process.env.OPENAI_API_KEY,
        baseURL,
        model,
        visionModel: process.env.OPENAI_VISION_MODEL || model,
      });
    }
  }

  const primary = providers[0];
  const fallback = providers[1] ?? null;

  return {
    provider: (primary?.provider ?? "none") as "nvidia" | "gemini" | "openai" | "custom" | "none",
    apiKey: primary?.apiKey ?? "",
    model: primary?.model ?? "nvidia/llama-3.1-nemotron-70b-instruct",
    visionModel: primary?.visionModel ?? "gemini-3.5-flash-lite",
    baseURL: primary?.baseURL,
    fallback,
    providers,
    // USD per 1M tokens, used to estimate cost per execution
    inputCostPerM: Number(process.env.OPENAI_INPUT_COST_PER_M ?? 0.15),
    outputCostPerM: Number(process.env.OPENAI_OUTPUT_COST_PER_M ?? 0.6),
    timeoutMs: Number(process.env.AI_TIMEOUT_MS ?? 60000),
    maxRetries: Math.min(3, Math.max(0, Number(process.env.AI_MAX_RETRIES ?? 1))),
  };
}

export function isAIConfigured() {
  return aiConfig().providers.length > 0;
}
