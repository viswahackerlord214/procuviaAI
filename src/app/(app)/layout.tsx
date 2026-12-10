import { AppShell } from "@/components/layout/app-shell";
import { requireOrgPage } from "@/lib/auth/context";
import { aiConfig, isAIConfigured } from "@/lib/env";
import type { Notification } from "@/lib/types";

export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireOrgPage();

  const [{ data: notifRows }, { data: readRows }] = await Promise.all([
    ctx.supabase
      .from("notifications")
      .select("*")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false })
      .limit(15),
    ctx.supabase.from("notification_reads").select("notification_id").eq("user_id", ctx.user.id),
  ]);

  const readSet = new Set((readRows ?? []).map((r) => r.notification_id));
  const notifications = ((notifRows ?? []) as Notification[]).map((n) => ({
    ...n,
    isRead: Boolean(n.read_at) || readSet.has(n.id),
  }));

  const ai = aiConfig();
  const aiOk = isAIConfigured();
  const aiLabel = aiOk
    ? `${ai.provider.toUpperCase()} · ${ai.model}${ai.fallback ? ` (Fallback: ${ai.fallback.provider.toUpperCase()})` : ""}`
    : "Deterministic mode (no API key)";

  return (
    <AppShell
      org={ctx.org}
      role={ctx.role}
      memberships={ctx.memberships}
      profile={ctx.profile}
      userEmail={ctx.user.email}
      notifications={notifications}
      aiConfigured={aiOk}
      aiLabel={aiLabel}
    >
      {children}
    </AppShell>
  );
}
