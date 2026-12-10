"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Camera,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  FolderKanban,
  MapPin,
  MessageSquare,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader, EmptyState, StatusBadge, SectionTitle } from "@/components/ui/blocks";
import { Card, CardContent, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";
import type { DailySiteReport, DailySiteReportComment, Project, ProjectMember, ProjectRole, SitePhoto, SiteWorkCategory } from "@/lib/types";
import { formatDate, formatDateTime, initials, titleCase, todayISO } from "@/lib/utils";
import {
  addDailyReportCommentAction,
  reviewDailySiteReportAction,
  saveDailySiteReportAction,
  uploadSitePhotosAction,
} from "@/lib/actions/sitepulse";
import { assignProjectMemberAction, removeProjectMemberAction } from "@/lib/actions/projects";

const CATEGORIES: SiteWorkCategory[] = ["civil", "structural", "electrical", "plumbing", "finishing", "mechanical", "safety", "other"];

type ProjectCardItem = Pick<
  Project,
  "id" | "name" | "code" | "description" | "project_type" | "location" | "client_name" | "status" | "start_date" | "end_date"
>;

export function SitePulseClient({
  projects,
  photos,
  reports,
  reportPhotoLinks,
  comments,
  projectMembers,
  orgMembers,
  profileMap,
  initialProjectId,
  initialTab,
  isAdmin,
  canCreateProject,
  canReview,
}: {
  projects: ProjectCardItem[];
  photos: SitePhoto[];
  reports: DailySiteReport[];
  reportPhotoLinks: { report_id: string; photo_id: string }[];
  comments: DailySiteReportComment[];
  projectMembers: ProjectMember[];
  orgMembers: { user_id: string; role: string }[];
  profileMap: Record<string, { name: string; email: string }>;
  initialProjectId: string;
  initialTab: "photos" | "reports" | "members";
  isAdmin: boolean;
  canCreateProject: boolean;
  canReview: boolean;
}) {
  const router = useRouter();
  const [activeProjectId, setActiveProjectId] = React.useState<string>(
    projects.some((p) => p.id === initialProjectId) ? initialProjectId : "",
  );
  const [accessDialogProject, setAccessDialogProject] = React.useState<ProjectCardItem | null>(null);

  // Sync URL query param if user arrived with ?project=...
  React.useEffect(() => {
    if (initialProjectId && projects.some((p) => p.id === initialProjectId)) {
      setActiveProjectId(initialProjectId);
    }
  }, [initialProjectId, projects]);

  function openProject(projectId: string) {
    setActiveProjectId(projectId);
    router.replace(`/sitepulse?project=${projectId}`);
  }

  function closeProject() {
    setActiveProjectId("");
    router.replace("/sitepulse");
  }

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  // Empty state if user has zero accessible projects
  if (projects.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="SitePulse"
          title="Project-Wise Site Manager"
          description="Select an assigned project to upload site photographs and submit daily construction progress reports."
        />
        <EmptyState
          icon={FolderKanban}
          title={isAdmin ? "No projects created yet" : "No projects assigned to you yet"}
          description={
            isAdmin
              ? "Create your first project in Projects, then assign site engineers and managers to grant SitePulse access."
              : "Ask your organization admin to grant you access to your assigned project(s)."
          }
          action={
            canCreateProject && (
              <Button asChild size="sm">
                <Link href="/projects">Create a Project</Link>
              </Button>
            )
          }
        />
      </div>
    );
  }

  // =========================================================================
  // VIEW 1: PROJECT-WISE RECTANGULAR CARDS OVERVIEW
  // =========================================================================
  if (!activeProject) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="SitePulse"
          title="SitePulse Projects"
          description="Click any project box below to view its site photographs, daily progress reports, and member access."
          actions={
            canCreateProject && (
              <Button asChild variant="outline" size="sm">
                <Link href="/projects">Manage Projects</Link>
              </Button>
            )
          }
        />

        <div className="space-y-3">
          {projects.map((proj) => {
            const projPhotos = photos.filter((ph) => ph.project_id === proj.id);
            const projReports = reports.filter((r) => r.project_id === proj.id);
            const projTeam = projectMembers.filter((m) => m.project_id === proj.id);
            const latestReport = projReports[0];
            const latestPhoto = projPhotos[0];

            return (
              <Card
                key={proj.id}
                className="transition-all hover:border-emerald-400 hover:shadow-sm"
              >
                <CardContent className="p-0">
                  <div className="flex flex-col justify-between gap-4 p-5 lg:flex-row lg:items-center">
                    {/* Left: Clickable Project Summary */}
                    <button
                      type="button"
                      onClick={() => openProject(proj.id)}
                      className="flex flex-1 items-start gap-4 text-left cursor-pointer min-w-0"
                    >
                      {/* Thumbnail or Icon */}
                      <div className="hidden h-16 w-20 shrink-0 overflow-hidden rounded-lg border bg-slate-100 sm:flex sm:items-center sm:justify-center">
                        {latestPhoto ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={`/api/site-photos/${latestPhoto.id}`} alt={proj.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                        ) : (
                          <Building2 className="h-6 w-6 text-slate-400" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-base font-semibold text-slate-900 hover:text-emerald-700">
                            {proj.name}
                          </h3>
                          {proj.code && (
                            <Badge variant="outline" className="font-mono text-[10px]">
                              {proj.code}
                            </Badge>
                          )}
                          <StatusBadge status={proj.status} />
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <Building2 className="h-3.5 w-3.5 text-slate-400" />
                            {titleCase(proj.project_type)}
                          </span>
                          {proj.location && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 text-slate-400" />
                              {proj.location}
                            </span>
                          )}
                          {proj.client_name && <span>Client: {proj.client_name}</span>}
                        </div>

                        {latestReport ? (
                          <p className="truncate text-xs text-slate-600">
                            <span className="font-medium text-emerald-700">Latest report ({formatDate(latestReport.report_date)}):</span>{" "}
                            {latestReport.work_completed}
                          </p>
                        ) : (
                          <p className="text-xs text-slate-400">No daily reports submitted yet — click to open project.</p>
                        )}
                      </div>
                    </button>

                    {/* Right: Metrics, Member Avatars, Admin Access Button & Open Arrow */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 lg:justify-end lg:border-t-0 lg:pt-0">
                      <div className="flex items-center gap-4 text-xs">
                        <div className="rounded-lg bg-slate-50 px-3 py-1.5 text-center">
                          <div className="font-semibold tabular text-slate-900">{projPhotos.length}</div>
                          <div className="text-[10px] text-slate-500">Photos</div>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-3 py-1.5 text-center">
                          <div className="font-semibold tabular text-slate-900">{projReports.length}</div>
                          <div className="text-[10px] text-slate-500">Reports</div>
                        </div>
                        <div className="rounded-lg bg-slate-50 px-3 py-1.5 text-center">
                          <div className="font-semibold tabular text-slate-900">{projTeam.length}</div>
                          <div className="text-[10px] text-slate-500">Members</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isAdmin && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setAccessDialogProject(proj)}
                          >
                            <UserPlus className="h-3.5 w-3.5 text-emerald-600" /> Access
                          </Button>
                        )}
                        <Button type="button" size="sm" onClick={() => openProject(proj.id)}>
                          Open <ChevronRight className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Admin Quick Member Access Modal from Card List */}
        {isAdmin && accessDialogProject && (
          <Dialog open={Boolean(accessDialogProject)} onOpenChange={(o) => !o && setAccessDialogProject(null)}>
            <DialogContent size="lg">
              <DialogHeader>
                <DialogTitle>Project Access — {accessDialogProject.name}</DialogTitle>
                <DialogDescription>
                  Grant or remove member access for this project. Only assigned members (and organization admins) can view or upload to this project.
                </DialogDescription>
              </DialogHeader>
              <ProjectAccessManager
                projectId={accessDialogProject.id}
                projectMembers={projectMembers.filter((m) => m.project_id === accessDialogProject.id)}
                orgMembers={orgMembers}
                profileMap={profileMap}
                isAdmin={isAdmin}
              />
            </DialogContent>
          </Dialog>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: SELECTED PROJECT'S DEDICATED SITEPULSE WORKSPACE
  // =========================================================================
  return (
    <ProjectSitePulseDetail
      project={activeProject}
      onBack={closeProject}
      photos={photos.filter((p) => p.project_id === activeProject.id)}
      reports={reports.filter((r) => r.project_id === activeProject.id)}
      reportPhotoLinks={reportPhotoLinks}
      comments={comments}
      projectMembers={projectMembers.filter((m) => m.project_id === activeProject.id)}
      orgMembers={orgMembers}
      profileMap={profileMap}
      initialTab={initialTab}
      isAdmin={isAdmin}
      canReview={canReview}
    />
  );
}

function ProjectSitePulseDetail({
  project,
  onBack,
  photos,
  reports,
  reportPhotoLinks,
  comments,
  projectMembers,
  orgMembers,
  profileMap,
  initialTab,
  isAdmin,
  canReview,
}: {
  project: ProjectCardItem;
  onBack: () => void;
  photos: SitePhoto[];
  reports: DailySiteReport[];
  reportPhotoLinks: { report_id: string; photo_id: string }[];
  comments: DailySiteReportComment[];
  projectMembers: ProjectMember[];
  orgMembers: { user_id: string; role: string }[];
  profileMap: Record<string, { name: string; email: string }>;
  initialTab: "photos" | "reports" | "members";
  isAdmin: boolean;
  canReview: boolean;
}) {
  const router = useRouter();
  const [categoryFilter, setCategoryFilter] = React.useState("");
  const [dateFilter, setDateFilter] = React.useState("");
  const [uploaderFilter, setUploaderFilter] = React.useState("");
  const [lightboxPhoto, setLightboxPhoto] = React.useState<SitePhoto | null>(null);
  const [commentText, setCommentText] = React.useState<Record<string, string>>({});

  const photoById = new Map(photos.map((p) => [p.id, p]));
  const uploaders = Array.from(new Set(photos.map((p) => p.uploaded_by).filter(Boolean) as string[]));

  const filteredPhotos = photos.filter((p) => {
    if (categoryFilter && p.work_category !== categoryFilter) return false;
    if (dateFilter && !(p.taken_at || p.created_at).startsWith(dateFilter)) return false;
    if (uploaderFilter && p.uploaded_by !== uploaderFilter) return false;
    return true;
  });

  const filteredReports = reports.filter((r) => {
    if (dateFilter && r.report_date !== dateFilter) return false;
    return true;
  });

  const personName = (uid: string | null) => (uid ? profileMap[uid]?.name || uid.slice(0, 8) : "Team Member");

  return (
    <div className="space-y-5">
      <div>
        <button
          type="button"
          onClick={onBack}
          className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> All SitePulse Projects
        </button>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{project.name}</h1>
              {project.code && <Badge variant="outline" className="font-mono text-xs">{project.code}</Badge>}
              <StatusBadge status={project.status} />
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {titleCase(project.project_type)}
              {project.location ? ` · ${project.location}` : ""}
              {project.client_name ? ` · Client: ${project.client_name}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href={`/projects/${project.id}`}>Project Procurement →</Link>
            </Button>
            <UploadPhotosDialog projectId={project.id} projectName={project.name} />
            <DailyReportDialog projectId={project.id} projectName={project.name} photos={photos} />
          </div>
        </div>
      </div>

      {/* Filters inside this project */}
      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-3">
          <Field label="Work Category (Photos)">
            <NativeSelect value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{titleCase(c)}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Filter by Date">
            <Input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} />
          </Field>
          <Field label="Uploaded By">
            <NativeSelect value={uploaderFilter} onChange={(e) => setUploaderFilter(e.target.value)}>
              <option value="">All Project Members</option>
              {uploaders.map((u) => (
                <option key={u} value={u}>{personName(u)}</option>
              ))}
            </NativeSelect>
          </Field>
        </CardContent>
      </Card>

      <Tabs defaultValue={initialTab}>
        <TabsList>
          <TabsTrigger value="photos">
            <Camera /> Site Photos ({filteredPhotos.length})
          </TabsTrigger>
          <TabsTrigger value="reports">
            <ClipboardCheck /> Daily Progress Reports ({filteredReports.length})
          </TabsTrigger>
          <TabsTrigger value="members">
            <Users /> Project Access ({projectMembers.length})
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: Project Photos */}
        <TabsContent value="photos">
          {filteredPhotos.length === 0 ? (
            <EmptyState
              icon={Camera}
              title="No site photographs in this project yet"
              description="Upload photos from your mobile camera or device gallery for this project."
            />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {filteredPhotos.map((ph) => (
                <button
                  key={ph.id}
                  type="button"
                  onClick={() => setLightboxPhoto(ph)}
                  className="group overflow-hidden rounded-xl border bg-white text-left shadow-xs transition-all hover:border-emerald-300 cursor-pointer"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/site-photos/${ph.id}`}
                      alt={ph.caption || ph.file_name}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform group-hover:scale-105"
                    />
                    <Badge variant="navy" className="absolute left-2 top-2 text-[10px]">
                      {titleCase(ph.work_category)}
                    </Badge>
                  </div>
                  <div className="p-3 space-y-1">
                    <div className="truncate text-xs font-semibold text-slate-900">{ph.caption || ph.file_name}</div>
                    {ph.activity_milestone && <div className="truncate text-[11px] text-emerald-700">{ph.activity_milestone}</div>}
                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span className="truncate">{personName(ph.uploaded_by)}</span>
                      <span className="shrink-0">{formatDate(ph.taken_at)}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </TabsContent>

        {/* TAB 2: Project Daily Reports */}
        <TabsContent value="reports" className="space-y-4">
          {filteredReports.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="No daily progress reports for this project yet"
              description="Submit a daily site report with completed work, ongoing activities, next-day plan, and supporting photos."
            />
          ) : (
            filteredReports.map((rep) => {
              const linkedPhotoIds = reportPhotoLinks.filter((l) => l.report_id === rep.id).map((l) => l.photo_id);
              const linkedPhotos = linkedPhotoIds.map((pid) => photoById.get(pid)).filter((x): x is SitePhoto => Boolean(x));
              const repComments = comments.filter((c) => c.report_id === rep.id);

              return (
                <Card key={rep.id}>
                  <CardContent className="p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">{formatDate(rep.report_date, "long")}</span>
                          <StatusBadge status={rep.status} />
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          Submitted by {personName(rep.submitted_by)} · {formatDateTime(rep.created_at)}
                        </div>
                      </div>
                      {canReview && rep.status === "submitted" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const res = await reviewDailySiteReportAction(rep.id, rep.project_id);
                            if (!res.ok) toast.error(res.error);
                            else {
                              toast.success("Report marked as reviewed");
                              router.refresh();
                            }
                          }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Mark Reviewed
                        </Button>
                      )}
                    </div>

                    <div className="grid gap-4 text-xs sm:grid-cols-2">
                      <div>
                        <div className="font-semibold uppercase tracking-wide text-emerald-700">Work Completed Today</div>
                        <p className="mt-1 whitespace-pre-wrap text-slate-700">{rep.work_completed}</p>
                      </div>
                      {rep.work_in_progress && (
                        <div>
                          <div className="font-semibold uppercase tracking-wide text-sky-700">In Progress</div>
                          <p className="mt-1 whitespace-pre-wrap text-slate-700">{rep.work_in_progress}</p>
                        </div>
                      )}
                      {rep.work_planned_next && (
                        <div>
                          <div className="font-semibold uppercase tracking-wide text-slate-500">Planned for Next Day</div>
                          <p className="mt-1 whitespace-pre-wrap text-slate-700">{rep.work_planned_next}</p>
                        </div>
                      )}
                      {rep.delays_issues && (
                        <div>
                          <div className="font-semibold uppercase tracking-wide text-amber-700">Delays / Issues</div>
                          <p className="mt-1 whitespace-pre-wrap text-amber-900">{rep.delays_issues}</p>
                        </div>
                      )}
                    </div>

                    {rep.remarks && (
                      <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                        <span className="font-semibold text-slate-800">Remarks: </span>
                        {rep.remarks}
                      </div>
                    )}

                    {linkedPhotos.length > 0 && (
                      <div>
                        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Supporting Photographs ({linkedPhotos.length})
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {linkedPhotos.map((ph) => (
                            <button
                              key={ph.id}
                              type="button"
                              onClick={() => setLightboxPhoto(ph)}
                              className="h-20 w-24 overflow-hidden rounded-lg border bg-slate-100 cursor-pointer"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={`/api/site-photos/${ph.id}`} alt={ph.caption || ph.file_name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Comments Thread */}
                    <div className="border-t pt-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                        <MessageSquare className="h-3.5 w-3.5" /> Comments ({repComments.length})
                      </div>
                      {repComments.map((c) => (
                        <div key={c.id} className="rounded-md bg-slate-50 px-3 py-2 text-xs">
                          <span className="font-semibold text-slate-900">{personName(c.author_id)}:</span>{" "}
                          <span className="text-slate-700">{c.comment}</span>
                        </div>
                      ))}
                      <form
                        className="flex gap-2"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const val = (commentText[rep.id] ?? "").trim();
                          if (!val) return;
                          const res = await addDailyReportCommentAction(rep.id, rep.project_id, val);
                          if (!res.ok) toast.error(res.error);
                          else {
                            setCommentText((prev) => ({ ...prev, [rep.id]: "" }));
                            router.refresh();
                          }
                        }}
                      >
                        <Input
                          value={commentText[rep.id] ?? ""}
                          onChange={(e) => setCommentText((prev) => ({ ...prev, [rep.id]: e.target.value }))}
                          placeholder="Add a review comment…"
                          className="h-8 text-xs"
                        />
                        <Button type="submit" size="sm" variant="outline">
                          <Send className="h-3.5 w-3.5" />
                        </Button>
                      </form>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        {/* TAB 3: Project Member Access */}
        <TabsContent value="members">
          <Card>
            <CardContent className="p-5">
              <SectionTitle>Assigned Project Members &amp; Permissions</SectionTitle>
              <ProjectAccessManager
                projectId={project.id}
                projectMembers={projectMembers}
                orgMembers={orgMembers}
                profileMap={profileMap}
                isAdmin={isAdmin}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Full-Screen Photo Lightbox */}
      <Dialog open={Boolean(lightboxPhoto)} onOpenChange={(o) => !o && setLightboxPhoto(null)}>
        <DialogContent size="xl">
          {lightboxPhoto && (
            <div className="space-y-3">
              <DialogHeader>
                <DialogTitle>{lightboxPhoto.caption || lightboxPhoto.file_name}</DialogTitle>
                <DialogDescription>
                  {project.name} · {titleCase(lightboxPhoto.work_category)}
                  {lightboxPhoto.activity_milestone ? ` · ${lightboxPhoto.activity_milestone}` : ""}
                </DialogDescription>
              </DialogHeader>
              <div className="overflow-hidden rounded-lg bg-slate-950">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/site-photos/${lightboxPhoto.id}`}
                  alt={lightboxPhoto.caption || lightboxPhoto.file_name}
                  className="max-h-[65vh] w-full object-contain"
                />
              </div>
              <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-500">
                <span>Uploaded by {personName(lightboxPhoto.uploaded_by)}</span>
                <span>{formatDateTime(lightboxPhoto.taken_at)}</span>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ProjectAccessManager({
  projectId,
  projectMembers,
  orgMembers,
  profileMap,
  isAdmin,
}: {
  projectId: string;
  projectMembers: ProjectMember[];
  orgMembers: { user_id: string; role: string }[];
  profileMap: Record<string, { name: string; email: string }>;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [selectedUser, setSelectedUser] = React.useState(orgMembers[0]?.user_id ?? "");
  const [selectedRole, setSelectedRole] = React.useState<ProjectRole>("site_engineer");
  const [busy, setBusy] = React.useState(false);

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedUser) return;
    setBusy(true);
    try {
      const res = await assignProjectMemberAction({
        project_id: projectId,
        user_id: selectedUser,
        role: selectedRole,
      });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Project access updated");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-900">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
        <span>
          Row-Level Security enforces project isolation: members not listed below (except Organization Admins) cannot see this project or its photos and reports.
        </span>
      </div>

      {isAdmin && (
        <form onSubmit={handleAssign} className="flex flex-wrap items-end gap-2">
          <div className="min-w-[200px] flex-1">
            <Field label="Select Organization Member">
              <NativeSelect value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)}>
                {orgMembers.map((m) => {
                  const info = profileMap[m.user_id];
                  return (
                    <option key={m.user_id} value={m.user_id}>
                      {info?.name || m.user_id.slice(0, 8)} {info?.email ? `(${info.email})` : ""}
                    </option>
                  );
                })}
              </NativeSelect>
            </Field>
          </div>
          <div className="w-48">
            <Field label="Project Role">
              <NativeSelect value={selectedRole} onChange={(e) => setSelectedRole(e.target.value as ProjectRole)}>
                <option value="project_manager">Project Manager</option>
                <option value="site_engineer">Site Engineer</option>
                <option value="procurement">Procurement</option>
                <option value="viewer">Viewer (Read-only)</option>
              </NativeSelect>
            </Field>
          </div>
          <Button type="submit" size="sm" loading={busy}>
            <UserPlus className="h-3.5 w-3.5" /> Grant Access
          </Button>
        </form>
      )}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Member</TableHead>
            <TableHead>Project Role</TableHead>
            {isAdmin && <TableHead className="text-right">Remove</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {projectMembers.length === 0 ? (
            <TableRow>
              <TableCell colSpan={isAdmin ? 3 : 2} className="py-6 text-center text-xs text-slate-500">
                Only Organization Admins currently have access. Assign team members above.
              </TableCell>
            </TableRow>
          ) : (
            projectMembers.map((pm) => {
              const info = profileMap[pm.user_id];
              const displayName = info?.name || "Member";
              return (
                <TableRow key={pm.id}>
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
                        {initials(displayName)}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-slate-900">{displayName}</div>
                        <div className="truncate text-xs text-slate-500">{info?.email || "No email on profile"}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{titleCase(pm.role)}</Badge>
                  </TableCell>
                  {isAdmin && (
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          const res = await removeProjectMemberAction(projectId, pm.id);
                          if (!res.ok) toast.error(res.error);
                          else {
                            toast.success("Access revoked");
                            router.refresh();
                          }
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-slate-400 hover:text-red-600" />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}

function UploadPhotosDialog({ projectId, projectName }: { projectId: string; projectName: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [category, setCategory] = React.useState<SiteWorkCategory>("civil");
  const [caption, setCaption] = React.useState("");
  const [milestone, setMilestone] = React.useState("");
  const [files, setFiles] = React.useState<FileList | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!files || files.length === 0) {
      toast.error("Select or capture at least one photo");
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("project_id", projectId);
      fd.append("work_category", category);
      fd.append("caption", caption);
      fd.append("activity_milestone", milestone);
      Array.from(files).forEach((f) => fd.append("files", f));
      const res = await uploadSitePhotosAction(fd);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Uploaded ${res.data.count} photograph(s)`);
      setOpen(false);
      setCaption("");
      setMilestone("");
      setFiles(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Camera className="h-4 w-4" /> Upload Site Photos
        </Button>
      </DialogTrigger>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Upload Site Photographs</DialogTitle>
          <DialogDescription>Project: {projectName}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Work Category" required>
              <NativeSelect value={category} onChange={(e) => setCategory(e.target.value as SiteWorkCategory)}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{titleCase(c)}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Activity / Milestone (optional)">
              <Input value={milestone} onChange={(e) => setMilestone(e.target.value)} placeholder="e.g. Slab Pouring L3" />
            </Field>
          </div>
          <Field label="Description / Caption">
            <Input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="e.g. Rebar installation completed on West Wing" />
          </Field>
          <Field label="Photographs (Camera or Gallery)" required>
            <Input
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              onChange={(e) => setFiles(e.target.files)}
              required
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>
              <Upload className="h-3.5 w-3.5" /> Upload
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DailyReportDialog({
  projectId,
  projectName,
  photos,
}: {
  projectId: string;
  projectName: string;
  photos: SitePhoto[];
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [reportDate, setReportDate] = React.useState(todayISO());
  const [workCompleted, setWorkCompleted] = React.useState("");
  const [workInProgress, setWorkInProgress] = React.useState("");
  const [workPlannedNext, setWorkPlannedNext] = React.useState("");
  const [delaysIssues, setDelaysIssues] = React.useState("");
  const [remarks, setRemarks] = React.useState("");
  const [selectedPhotos, setSelectedPhotos] = React.useState<string[]>([]);

  const recentPhotos = photos.slice(0, 12);

  async function save(status: "draft" | "submitted") {
    if (!workCompleted.trim()) {
      toast.error("Please describe the work completed today");
      return;
    }
    setBusy(true);
    try {
      const res = await saveDailySiteReportAction({
        project_id: projectId,
        report_date: reportDate,
        status,
        work_completed: workCompleted,
        work_in_progress: workInProgress,
        work_planned_next: workPlannedNext,
        delays_issues: delaysIssues || null,
        remarks: remarks || null,
        photo_ids: selectedPhotos,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(status === "draft" ? "Draft saved" : "Daily site report submitted");
      setOpen(false);
      setWorkCompleted("");
      setWorkInProgress("");
      setWorkPlannedNext("");
      setDelaysIssues("");
      setRemarks("");
      setSelectedPhotos([]);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="navy">
          <ClipboardCheck className="h-4 w-4" /> Submit Daily Report
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Daily Site Progress Report</DialogTitle>
          <DialogDescription>Project: {projectName}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Reporting Date" required>
            <Input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} />
          </Field>
          <Field label="Work Completed Today" required>
            <Textarea value={workCompleted} onChange={(e) => setWorkCompleted(e.target.value)} rows={2} placeholder="Completed 2nd floor column shuttering and poured 45 cubic meters of M30 concrete." />
          </Field>
          <Field label="Activities Currently in Progress">
            <Textarea value={workInProgress} onChange={(e) => setWorkInProgress(e.target.value)} rows={2} />
          </Field>
          <Field label="Work Planned for Next Day">
            <Textarea value={workPlannedNext} onChange={(e) => setWorkPlannedNext(e.target.value)} rows={2} />
          </Field>
          <Field label="Delays or Problems Encountered">
            <Textarea value={delaysIssues} onChange={(e) => setDelaysIssues(e.target.value)} rows={2} placeholder="e.g. Steel delivery delayed by 4 hours due to gate congestion." />
          </Field>
          <Field label="Additional Remarks">
            <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </Field>

          {recentPhotos.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-700">Attach Supporting Photographs ({selectedPhotos.length} selected)</div>
              <div className="flex flex-wrap gap-2">
                {recentPhotos.map((ph) => {
                  const active = selectedPhotos.includes(ph.id);
                  return (
                    <button
                      key={ph.id}
                      type="button"
                      onClick={() =>
                        setSelectedPhotos((prev) => (prev.includes(ph.id) ? prev.filter((id) => id !== ph.id) : [...prev, ph.id]))
                      }
                      className={`h-16 w-20 overflow-hidden rounded-lg border-2 cursor-pointer ${active ? "border-emerald-600 ring-2 ring-emerald-200" : "border-slate-200"}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/site-photos/${ph.id}`} alt={ph.file_name} className="h-full w-full object-cover" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" variant="secondary" loading={busy} onClick={() => save("draft")}>Save Draft</Button>
            <Button type="button" loading={busy} onClick={() => save("submitted")}>Submit Report</Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
