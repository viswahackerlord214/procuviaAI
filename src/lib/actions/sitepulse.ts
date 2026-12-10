"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseOrThrow, requireOrg, safeAction, unwrap } from "@/lib/auth/context";
import { audit, notify } from "@/lib/services/audit";
import { todayISO } from "@/lib/utils";

const ALLOWED_PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const MAX_PHOTO_BYTES = 15 * 1024 * 1024; // 15 MB

export async function uploadSitePhotosAction(formData: FormData) {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    const projectId = String(formData.get("project_id") ?? "").trim();
    const caption = String(formData.get("caption") ?? "").trim() || null;
    const workCategory = String(formData.get("work_category") ?? "civil").trim();
    const activityMilestone = String(formData.get("activity_milestone") ?? "").trim() || null;

    if (!projectId) throw new Error("Select a project");

    const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length === 0) throw new Error("Select at least one photograph to upload");

    const uploadedIds: string[] = [];

    for (const file of files) {
      if (file.size > MAX_PHOTO_BYTES) {
        throw new Error(`"${file.name}" exceeds the 15 MB photo limit`);
      }
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
      const mime = file.type || (ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg");
      if (!ALLOWED_PHOTO_TYPES.has(mime) && !["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(ext)) {
        throw new Error(`Unsupported image format for "${file.name}"`);
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 80);
      const storagePath = `${ctx.org.id}/${projectId}/${randomUUID()}-${safeName}`;

      const { error: uploadErr } = await ctx.supabase.storage.from("site-photos").upload(storagePath, buffer, {
        contentType: mime,
        upsert: false,
      });
      if (uploadErr) throw new Error(`Photo upload failed: ${uploadErr.message}`);

      const photo = unwrap(
        await ctx.supabase
          .from("site_photos")
          .insert({
            organization_id: ctx.org.id,
            project_id: projectId,
            storage_path: storagePath,
            file_name: file.name,
            mime_type: mime,
            size_bytes: buffer.length,
            caption,
            work_category: workCategory,
            activity_milestone: activityMilestone,
            uploaded_by: ctx.user.id,
          })
          .select("id")
          .single(),
        "Save site photo",
      );
      uploadedIds.push(photo.id);
    }

    await audit(ctx, "site_photos.uploaded", "project", projectId, { count: uploadedIds.length, work_category: workCategory });
    revalidatePath("/sitepulse");
    revalidatePath("/approvals");
    revalidatePath(`/projects/${projectId}`);
    return { count: uploadedIds.length, photoIds: uploadedIds };
  }, "Site photograph(s) uploaded");
}

const reportSchema = z.object({
  id: z.string().uuid().optional(),
  project_id: z.string().uuid("Select a project"),
  report_date: z.string().default(() => todayISO()),
  status: z.enum(["draft", "submitted"]).default("submitted"),
  work_completed: z.string().trim().min(1, "Enter work completed today").max(4000),
  work_in_progress: z.string().trim().max(4000).default(""),
  work_planned_next: z.string().trim().max(4000).default(""),
  delays_issues: z.string().trim().max(4000).nullable().optional(),
  remarks: z.string().trim().max(4000).nullable().optional(),
  photo_ids: z.array(z.string().uuid()).default([]),
});

export async function saveDailySiteReportAction(input: z.infer<typeof reportSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    const data = parseOrThrow(reportSchema, input);

    let reportId = data.id;
    if (reportId) {
      unwrap(
        await ctx.supabase
          .from("daily_site_reports")
          .update({
            report_date: data.report_date,
            status: data.status,
            work_completed: data.work_completed,
            work_in_progress: data.work_in_progress,
            work_planned_next: data.work_planned_next,
            delays_issues: data.delays_issues || null,
            remarks: data.remarks || null,
          })
          .eq("id", reportId)
          .eq("project_id", data.project_id),
        "Update daily site report",
      );
    } else {
      const created = unwrap(
        await ctx.supabase
          .from("daily_site_reports")
          .insert({
            organization_id: ctx.org.id,
            project_id: data.project_id,
            report_date: data.report_date,
            submitted_by: ctx.user.id,
            status: data.status,
            work_completed: data.work_completed,
            work_in_progress: data.work_in_progress,
            work_planned_next: data.work_planned_next,
            delays_issues: data.delays_issues || null,
            remarks: data.remarks || null,
          })
          .select("id")
          .single(),
        "Create daily site report",
      );
      reportId = created.id;
    }

    if (data.photo_ids.length > 0 && reportId) {
      await ctx.supabase.from("daily_site_report_photos").upsert(
        data.photo_ids.map((pid) => ({
          organization_id: ctx.org.id,
          report_id: reportId!,
          photo_id: pid,
        })),
        { onConflict: "report_id,photo_id" },
      );
    }

    if (data.status === "submitted") {
      await notify(ctx, {
        type: "daily_site_report",
        severity: "info",
        title: `Daily Site Report submitted (${data.report_date})`,
        body: data.work_completed.slice(0, 120),
        link: `/projects/${data.project_id}`,
      });
    }

    await audit(ctx, `daily_report.${data.status}`, "daily_site_report", reportId ?? null, { project_id: data.project_id });
    revalidatePath("/sitepulse");
    revalidatePath(`/projects/${data.project_id}`);
    return { id: reportId };
  }, "Daily site report saved");
}

export async function reviewDailySiteReportAction(reportId: string, projectId: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    unwrap(
      await ctx.supabase
        .from("daily_site_reports")
        .update({ status: "reviewed", reviewed_by: ctx.user.id, reviewed_at: new Date().toISOString() })
        .eq("id", reportId)
        .eq("project_id", projectId),
      "Review daily report",
    );
    await audit(ctx, "daily_report.reviewed", "daily_site_report", reportId, { project_id: projectId });
    revalidatePath("/sitepulse");
    revalidatePath("/approvals");
    revalidatePath(`/projects/${projectId}`);
    return { ok: true };
  }, "Report marked as reviewed");
}

export async function addDailyReportCommentAction(reportId: string, projectId: string, comment: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("read");
    const text = comment.trim();
    if (!text) throw new Error("Comment cannot be empty");
    unwrap(
      await ctx.supabase.from("daily_site_report_comments").insert({
        organization_id: ctx.org.id,
        report_id: reportId,
        author_id: ctx.user.id,
        comment: text,
      }),
      "Add report comment",
    );
    revalidatePath("/sitepulse");
    revalidatePath("/approvals");
    revalidatePath(`/projects/${projectId}`);
    return { ok: true };
  }, "Comment added");
}
