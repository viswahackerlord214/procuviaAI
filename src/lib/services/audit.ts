import type { OrgContext } from "@/lib/auth/context";

/** Append an audit log entry. Never throws — auditing must not break the action. */
export async function audit(ctx: OrgContext, action: string, entityType: string, entityId: string | null, details: Record<string, unknown> = {}) {
  const { error } = await ctx.supabase.from("audit_logs").insert({
    organization_id: ctx.org.id,
    actor_id: ctx.user.id,
    action,
    entity_type: entityType,
    entity_id: entityId,
    details,
  });
  if (error) console.error("[audit] failed", action, error.message);
}

/** Create an in-app notification (userId null = all organization members). */
export async function notify(
  ctx: OrgContext,
  n: { type: string; title: string; body?: string; link?: string; severity?: "info" | "success" | "warning" | "critical"; userId?: string | null },
) {
  const { error } = await ctx.supabase.from("notifications").insert({
    organization_id: ctx.org.id,
    user_id: n.userId ?? null,
    type: n.type,
    title: n.title,
    body: n.body ?? null,
    link: n.link ?? null,
    severity: n.severity ?? "info",
  });
  if (error) console.error("[notify] failed", n.type, error.message);
}
