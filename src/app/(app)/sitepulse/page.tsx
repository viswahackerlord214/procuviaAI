import { requireOrgPage } from "@/lib/auth/context";
import type { DailySiteReport, DailySiteReportComment, Project, ProjectMember, SitePhoto } from "@/lib/types";
import { SitePulseClient } from "./sitepulse-client";

export default async function SitePulsePage({ searchParams }: { searchParams: Promise<{ project?: string; tab?: string }> }) {
  const ctx = await requireOrgPage();
  const { project: initialProjectId, tab } = await searchParams;

  const [
    { data: projects },
    { data: photos },
    { data: reports },
    { data: reportPhotos },
    { data: comments },
    { data: projectMembers },
    { data: orgMembers },
    { data: profiles },
  ] = await Promise.all([
    ctx.supabase
      .from("projects")
      .select("id, name, code, description, project_type, location, client_name, status, start_date, end_date")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false }),
    ctx.supabase.from("site_photos").select("*").eq("organization_id", ctx.org.id).order("taken_at", { ascending: false }).limit(200),
    ctx.supabase.from("daily_site_reports").select("*").eq("organization_id", ctx.org.id).order("report_date", { ascending: false }).limit(100),
    ctx.supabase.from("daily_site_report_photos").select("report_id, photo_id").eq("organization_id", ctx.org.id),
    ctx.supabase.from("daily_site_report_comments").select("*").eq("organization_id", ctx.org.id).order("created_at"),
    ctx.supabase.from("project_members").select("*").eq("organization_id", ctx.org.id),
    ctx.supabase.from("organization_members").select("user_id, role").eq("organization_id", ctx.org.id),
    ctx.supabase.from("profiles").select("id, full_name, email"),
  ]);

  const profileMap: Record<string, { name: string; email: string }> = {};
  for (const p of (profiles ?? []) as { id: string; full_name: string | null; email: string | null }[]) {
    profileMap[p.id] = {
      name: p.full_name || p.email || p.id.slice(0, 8),
      email: p.email || "",
    };
  }

  return (
    <SitePulseClient
      projects={
        (projects ?? []) as Pick<
          Project,
          "id" | "name" | "code" | "description" | "project_type" | "location" | "client_name" | "status" | "start_date" | "end_date"
        >[]
      }
      photos={(photos ?? []) as SitePhoto[]}
      reports={(reports ?? []) as DailySiteReport[]}
      reportPhotoLinks={(reportPhotos ?? []) as { report_id: string; photo_id: string }[]}
      comments={(comments ?? []) as DailySiteReportComment[]}
      projectMembers={(projectMembers ?? []) as ProjectMember[]}
      orgMembers={(orgMembers ?? []) as { user_id: string; role: string }[]}
      profileMap={profileMap}
      initialProjectId={initialProjectId ?? ""}
      initialTab={tab === "reports" ? "reports" : tab === "members" ? "members" : "photos"}
      isAdmin={ctx.isAdmin}
      canCreateProject={ctx.canWrite}
      canReview={ctx.isAdmin || ctx.role === "procurement_manager"}
    />
  );
}
