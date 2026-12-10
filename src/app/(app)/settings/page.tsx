import { requireOrgPage } from "@/lib/auth/context";
import { aiConfig, isAIConfigured } from "@/lib/env";
import { SettingsClient } from "./settings-client";

export default async function SettingsPage() {
  const ctx = await requireOrgPage();
  const [{ data: membersRaw }, { data: profiles }] = await Promise.all([
    ctx.supabase
      .from("organization_members")
      .select("id, user_id, role, created_at")
      .eq("organization_id", ctx.org.id)
      .order("created_at"),
    ctx.supabase.from("profiles").select("id, full_name, email"),
  ]);
  const profMap = new Map(((profiles ?? []) as { id: string; full_name: string | null; email: string | null }[]).map((p) => [p.id, p]));
  const members = ((membersRaw ?? []) as { id: string; user_id: string; role: "admin" | "procurement_manager" | "viewer" }[]).map((m) => ({
    ...m,
    profile: profMap.get(m.user_id) ?? null,
  }));

  const ai = aiConfig();
  return (
    <SettingsClient
      org={ctx.org}
      profile={ctx.profile}
      role={ctx.role}
      isAdmin={ctx.isAdmin}
      canWrite={ctx.canWrite}
      members={(members ?? []) as unknown as { id: string; user_id: string; role: "admin" | "procurement_manager" | "viewer"; profile?: { full_name: string | null; email: string | null } | null }[]}
      aiConfigured={isAIConfigured()}
      aiProvider={ai.provider}
      aiModel={ai.model}
      aiFallbackLabel={ai.fallback ? `${ai.fallback.provider} · ${ai.fallback.model}` : null}
    />
  );
}
