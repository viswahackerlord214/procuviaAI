"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getUser, ORG_COOKIE, parseOrThrow, requireOrg, safeAction, unwrap } from "@/lib/auth/context";
import { audit } from "@/lib/services/audit";

const createOrgSchema = z.object({
  name: z.string().trim().min(2, "Organization name must be at least 2 characters").max(120),
  industry: z.string().trim().max(80).optional(),
  country: z.string().trim().max(60).default("India"),
  currency: z.string().trim().length(3, "Use a 3-letter ISO currency code").default("INR"),
  isDemo: z.boolean().optional(),
});

export async function createOrganizationAction(input: z.infer<typeof createOrgSchema>) {
  return safeAction(async () => {
    const u = await getUser();
    if (!u) throw new Error("Not signed in");
    const data = parseOrThrow(createOrgSchema, input);

    const orgId = unwrap(
      await u.supabase.rpc("create_organization", {
        p_name: data.name,
        p_industry: data.industry || null,
        p_country: data.country,
        p_currency: data.currency.toUpperCase(),
        p_is_demo: Boolean(data.isDemo),
      }),
      "Create organization",
    ) as string;

    const cookieStore = await cookies();
    cookieStore.set(ORG_COOKIE, orgId, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
    revalidatePath("/", "layout");
    return { id: orgId };
  }, "Organization created");
}

export async function switchOrganizationAction(orgId: string) {
  return safeAction(async () => {
    const u = await getUser();
    if (!u) throw new Error("Not signed in");
    const { data } = await u.supabase
      .from("organization_members")
      .select("organization_id")
      .eq("organization_id", orgId)
      .eq("user_id", u.user.id)
      .maybeSingle();
    if (!data) throw new Error("You are not a member of that organization");
    const cookieStore = await cookies();
    cookieStore.set(ORG_COOKIE, orgId, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
    revalidatePath("/", "layout");
    return { orgId };
  });
}

const updateOrgSchema = z.object({
  name: z.string().trim().min(2).max(120),
  industry: z.string().trim().max(80).nullable().optional(),
  country: z.string().trim().max(60).nullable().optional(),
  currency: z.string().trim().length(3),
  default_tax_rate: z.coerce.number().min(0).max(100),
  address: z.string().trim().max(400).nullable().optional(),
  tax_id: z.string().trim().max(60).nullable().optional(),
});

export async function updateOrganizationAction(input: z.infer<typeof updateOrgSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("admin");
    const data = parseOrThrow(updateOrgSchema, input);
    unwrap(
      await ctx.supabase
        .from("organizations")
        .update({
          name: data.name,
          industry: data.industry || null,
          country: data.country || null,
          currency: data.currency.toUpperCase(),
          default_tax_rate: data.default_tax_rate,
          address: data.address || null,
          tax_id: data.tax_id || null,
        })
        .eq("id", ctx.org.id),
      "Update organization",
    );
    await audit(ctx, "organization.updated", "organization", ctx.org.id, { name: data.name });
    revalidatePath("/", "layout");
    return { ok: true };
  }, "Organization settings saved");
}

const updateProfileSchema = z.object({
  full_name: z.string().trim().min(2).max(100),
  job_title: z.string().trim().max(80).nullable().optional(),
});

export async function updateProfileAction(input: z.infer<typeof updateProfileSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    const data = parseOrThrow(updateProfileSchema, input);
    unwrap(
      await ctx.supabase
        .from("profiles")
        .update({ full_name: data.full_name, job_title: data.job_title || null })
        .eq("id", ctx.user.id),
      "Update profile",
    );
    revalidatePath("/", "layout");
    return { ok: true };
  }, "Profile updated");
}

const inviteSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum(["admin", "procurement_manager", "viewer"]),
});

export async function inviteMemberAction(input: z.infer<typeof inviteSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("admin");
    const data = parseOrThrow(inviteSchema, input);
    unwrap(
      await ctx.supabase.from("organization_invitations").upsert(
        {
          organization_id: ctx.org.id,
          email: data.email.toLowerCase(),
          role: data.role,
          invited_by: ctx.user.id,
          accepted_at: null,
        },
        { onConflict: "organization_id,email" },
      ),
      "Invite member",
    );
    await audit(ctx, "member.invited", "organization_invitation", data.email.toLowerCase(), { role: data.role });
    revalidatePath("/settings");
    return { email: data.email.toLowerCase() };
  }, "Invitation recorded — user will join automatically when they sign up or sign in");
}

export async function updateMemberRoleAction(memberId: string, role: "admin" | "procurement_manager" | "viewer") {
  return safeAction(async () => {
    const ctx = await requireOrg("admin");
    unwrap(
      await ctx.supabase
        .from("organization_members")
        .update({ role })
        .eq("id", memberId)
        .eq("organization_id", ctx.org.id),
      "Update member role",
    );
    await audit(ctx, "member.role_updated", "organization_member", memberId, { role });
    revalidatePath("/settings");
    return { ok: true };
  }, "Role updated");
}

export async function removeMemberAction(memberId: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("admin");
    unwrap(
      await ctx.supabase
        .from("organization_members")
        .delete()
        .eq("id", memberId)
        .eq("organization_id", ctx.org.id),
      "Remove member",
    );
    await audit(ctx, "member.removed", "organization_member", memberId);
    revalidatePath("/settings");
    return { ok: true };
  }, "Member removed");
}

export async function markNotificationReadAction(notificationId: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    await ctx.supabase
      .from("notification_reads")
      .upsert({ notification_id: notificationId, user_id: ctx.user.id }, { onConflict: "notification_id,user_id" });
    revalidatePath("/", "layout");
    return { ok: true };
  });
}

export async function redirectToDashboard() {
  redirect("/dashboard");
}
