import { requireOrgPage } from "@/lib/auth/context";
import { isAIConfigured, aiConfig } from "@/lib/env";
import { CopilotClient } from "./copilot-client";

export default async function CopilotPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const ctx = await requireOrgPage();
  const { c } = await searchParams;

  const { data: conversations } = await ctx.supabase
    .from("ai_conversations")
    .select("*")
    .eq("organization_id", ctx.org.id)
    .eq("user_id", ctx.user.id)
    .order("updated_at", { ascending: false })
    .limit(25);

  const activeId = c && (conversations ?? []).some((x) => x.id === c) ? c : conversations?.[0]?.id ?? null;

  const { data: messages } = activeId
    ? await ctx.supabase.from("ai_messages").select("*").eq("conversation_id", activeId).order("created_at")
    : { data: [] };

  const ai = aiConfig();
  return (
    <CopilotClient
      conversations={conversations ?? []}
      activeId={activeId}
      initialMessages={messages ?? []}
      aiConfigured={isAIConfigured()}
      aiLabel={
        isAIConfigured()
          ? `${ai.provider.toUpperCase()} · ${ai.model}${ai.fallback ? ` (+ ${ai.fallback.provider.toUpperCase()} fallback)` : ""}`
          : "Rule-based tool mode (no AI key)"
      }
    />
  );
}
