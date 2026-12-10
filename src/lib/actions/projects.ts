"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseOrThrow, requireOrg, safeAction, unwrap } from "@/lib/auth/context";
import { audit } from "@/lib/services/audit";

const projectSchema = z.object({
  name: z.string().trim().min(2, "Project name must be at least 2 characters").max(160),
  code: z.string().trim().max(40).nullable().optional(),
  description: z.string().trim().max(1500).nullable().optional(),
  project_type: z.enum(["civil", "electrical", "infrastructure", "commercial", "residential", "industrial", "other"]).default("civil"),
  location: z.string().trim().max(200).nullable().optional(),
  client_name: z.string().trim().max(160).nullable().optional(),
  project_manager_id: z.string().uuid().nullable().optional(),
  start_date: z.string().nullable().optional(),
  end_date: z.string().nullable().optional(),
  approved_budget: z.coerce.number().min(0).default(0),
  status: z.enum(["planning", "active", "on_hold", "completed", "cancelled"]).default("active"),
});

export async function createProjectAction(input: z.infer<typeof projectSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const data = parseOrThrow(projectSchema, input);

    const project = unwrap(
      await ctx.supabase
        .from("projects")
        .insert({
          organization_id: ctx.org.id,
          name: data.name,
          code: data.code || null,
          description: data.description || null,
          project_type: data.project_type,
          location: data.location || null,
          client_name: data.client_name || null,
          project_manager_id: data.project_manager_id || ctx.user.id,
          start_date: data.start_date || null,
          end_date: data.end_date || null,
          approved_budget: data.approved_budget,
          status: data.status,
          created_by: ctx.user.id,
        })
        .select("*")
        .single(),
      "Create project",
    );

    // Automatically add creator (and designated PM if different) to project_members
    const membersToAdd = [{ organization_id: ctx.org.id, project_id: project.id, user_id: ctx.user.id, role: "project_manager" }];
    if (data.project_manager_id && data.project_manager_id !== ctx.user.id) {
      membersToAdd.push({ organization_id: ctx.org.id, project_id: project.id, user_id: data.project_manager_id, role: "project_manager" });
    }
    await ctx.supabase.from("project_members").upsert(membersToAdd, { onConflict: "project_id,user_id" });

    await audit(ctx, "project.created", "project", project.id, { name: data.name, budget: data.approved_budget });
    revalidatePath("/projects");
    revalidatePath("/sitepulse");
    return project as { id: string; name: string };
  }, "Project created");
}

export async function assignProjectMemberAction(input: {
  project_id: string;
  user_id: string;
  role: "project_manager" | "site_engineer" | "procurement" | "viewer";
}) {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    unwrap(
      await ctx.supabase.from("project_members").upsert(
        {
          organization_id: ctx.org.id,
          project_id: input.project_id,
          user_id: input.user_id,
          role: input.role,
        },
        { onConflict: "project_id,user_id" },
      ),
      "Assign project member",
    );
    await audit(ctx, "project.member_assigned", "project", input.project_id, { user_id: input.user_id, role: input.role });
    revalidatePath(`/projects/${input.project_id}`);
    revalidatePath("/sitepulse");
    return { ok: true };
  }, "Project member assigned");
}

export async function removeProjectMemberAction(projectId: string, memberId: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    unwrap(
      await ctx.supabase.from("project_members").delete().eq("id", memberId).eq("project_id", projectId),
      "Remove project member",
    );
    await audit(ctx, "project.member_removed", "project", projectId, { member_id: memberId });
    revalidatePath(`/projects/${projectId}`);
    revalidatePath("/sitepulse");
    return { ok: true };
  }, "Member removed from project");
}

const requestSchema = z.object({
  project_id: z.string().uuid(),
  title: z.string().trim().min(2, "Title is required").max(200),
  description: z.string().trim().max(1000).nullable().optional(),
  category: z.string().trim().max(80).nullable().optional(),
  quantity: z.coerce.number().positive().nullable().optional(),
  unit: z.string().trim().max(40).nullable().optional(),
  estimated_budget: z.coerce.number().min(0).nullable().optional(),
  needed_by: z.string().nullable().optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
});

export async function createProcurementRequestAction(input: z.infer<typeof requestSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    const data = parseOrThrow(requestSchema, input);
    const reqNumber = unwrap(
      await ctx.supabase.rpc("next_document_number", { p_org: ctx.org.id, p_prefix: "PR" }),
      "Generate request number",
    ) as string;

    const row = unwrap(
      await ctx.supabase
        .from("procurement_requests")
        .insert({
          organization_id: ctx.org.id,
          project_id: data.project_id,
          request_number: reqNumber,
          title: data.title,
          description: data.description || null,
          category: data.category || null,
          quantity: data.quantity ?? null,
          unit: data.unit || null,
          estimated_budget: data.estimated_budget ?? null,
          needed_by: data.needed_by || null,
          priority: data.priority,
          status: "open",
          requested_by: ctx.user.id,
        })
        .select("*")
        .single(),
      "Create procurement request",
    );
    await audit(ctx, "procurement_request.created", "procurement_request", row.id, { project_id: data.project_id, title: data.title });
    revalidatePath(`/projects/${data.project_id}`);
    return row;
  }, "Procurement request created");
}

export async function updateProcurementRequestStatusAction(
  requestId: string,
  projectId: string,
  status: "open" | "in_quoting" | "ordered" | "fulfilled" | "cancelled",
) {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    unwrap(
      await ctx.supabase.from("procurement_requests").update({ status }).eq("id", requestId).eq("project_id", projectId),
      "Update procurement request",
    );
    revalidatePath(`/projects/${projectId}`);
    return { ok: true };
  }, "Request status updated");
}
