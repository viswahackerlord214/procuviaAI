"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, ClipboardList, FileSpreadsheet, Plus, ShoppingCart, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, StatCard, StatusBadge, KeyValue, SectionTitle } from "@/components/ui/blocks";
import { Card, CardContent, Badge, Progress } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import type { DailySiteReport, ProcurementRequest, Project, ProjectRole, SitePhoto } from "@/lib/types";
import { formatCurrency, formatDate, titleCase, toNumber } from "@/lib/utils";
import { assignProjectMemberAction, createProcurementRequestAction, removeProjectMemberAction, updateProcurementRequestStatusAction } from "@/lib/actions/projects";

export function ProjectWorkspace({
  project,
  requests,
  sessions,
  purchaseOrders,
  invoices,
  transactions,
  photos,
  reports,
  projectMembers,
  orgMembers,
  currency,
  canManage,
}: {
  project: Project;
  requests: ProcurementRequest[];
  sessions: { id: string; title: string; status: string; category: string | null; created_at: string }[];
  purchaseOrders: { id: string; po_number: string; status: string; total_amount: unknown; expected_delivery_date: string | null; supplier?: { name: string } | null }[];
  invoices: { id: string; invoice_number: string; status: string; match_status: string; total_amount: unknown; disputed_amount: unknown }[];
  transactions: { total_amount: unknown; category: string | null }[];
  photos: SitePhoto[];
  reports: DailySiteReport[];
  projectMembers: { id: string; user_id: string; role: string; profile?: { full_name: string | null; email: string | null } | null }[];
  orgMembers: { user_id: string; profile?: { full_name: string | null; email: string | null } | null }[];
  currency: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const budget = toNumber(project.approved_budget) ?? 0;
  const totalSpend = transactions.reduce((s, t) => s + (toNumber(t.total_amount) ?? 0), 0);
  const utilPct = budget > 0 ? Math.round((totalSpend / budget) * 100) : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/projects", label: "All Projects" }}
        eyebrow={`${titleCase(project.project_type)} Project${project.code ? ` · ${project.code}` : ""}`}
        title={project.name}
        description={project.description || `${project.client_name ? `Client: ${project.client_name} · ` : ""}${project.location || "No location specified"}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={project.status} />
            <Button variant="outline" size="sm" asChild>
              <Link href={`/sitepulse?project=${project.id}`}>
                <Camera className="h-3.5 w-3.5" /> Open SitePulse
              </Link>
            </Button>
            <NewRequestDialog projectId={project.id} />
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Approved Budget" value={formatCurrency(budget, currency)} />
        <StatCard
          label="Procurement Spend"
          value={formatCurrency(totalSpend, currency)}
          sub={`${utilPct}% of approved budget`}
        />
        <StatCard
          label="Purchase Orders"
          value={purchaseOrders.filter((p) => p.status !== "cancelled").length}
          sub={`${sessions.length} quote session(s) · ${invoices.length} invoice(s)`}
        />
        <StatCard
          label="SitePulse Activity"
          value={`${photos.length} photos`}
          sub={`${reports.length} daily report(s)`}
        />
      </div>

      <Card>
        <CardContent className="p-5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700">Project Budget Utilization</span>
            <span className="font-semibold tabular">{utilPct}%</span>
          </div>
          <Progress value={Math.min(100, utilPct)} tone={utilPct > 100 ? "danger" : utilPct >= 80 ? "warning" : "default"} />
          <dl className="grid gap-4 pt-2 sm:grid-cols-2 lg:grid-cols-4">
            <KeyValue label="Client" value={project.client_name} />
            <KeyValue label="Location" value={project.location} />
            <KeyValue label="Start Date" value={formatDate(project.start_date)} />
            <KeyValue label="End Date" value={formatDate(project.end_date)} />
          </dl>
        </CardContent>
      </Card>

      <Tabs defaultValue="requests">
        <TabsList>
          <TabsTrigger value="requests"><ClipboardList /> Procurement Requests ({requests.length})</TabsTrigger>
          <TabsTrigger value="procurement"><ShoppingCart /> Quotes, POs &amp; Invoices ({sessions.length + purchaseOrders.length})</TabsTrigger>
          <TabsTrigger value="sitepulse"><Camera /> SitePulse Updates ({photos.length + reports.length})</TabsTrigger>
          <TabsTrigger value="team"><Users /> Team &amp; Access ({projectMembers.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="requests">
          <Card>
            <CardContent className="p-5">
              <SectionTitle action={<NewRequestDialog projectId={project.id} />}>Project Procurement Requests</SectionTitle>
              {requests.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">No procurement requests for this project yet.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Req #</TableHead>
                      <TableHead>Title</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Est. Budget</TableHead>
                      <TableHead>Needed By</TableHead>
                      <TableHead>Priority</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {requests.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="font-mono text-xs font-semibold">{r.request_number}</TableCell>
                        <TableCell className="font-medium text-slate-900">{r.title}</TableCell>
                        <TableCell className="text-xs">{r.category || "—"}</TableCell>
                        <TableCell className="text-right tabular text-xs">{r.quantity != null ? `${r.quantity} ${r.unit ?? ""}` : "—"}</TableCell>
                        <TableCell className="text-right tabular text-xs">{formatCurrency(r.estimated_budget, currency)}</TableCell>
                        <TableCell className="text-xs">{formatDate(r.needed_by)}</TableCell>
                        <TableCell><StatusBadge status={r.priority} /></TableCell>
                        <TableCell>
                          <NativeSelect
                            className="h-7 w-32 text-xs"
                            value={r.status}
                            onChange={async (e) => {
                              const res = await updateProcurementRequestStatusAction(r.id, project.id, e.target.value as ProcurementRequest["status"]);
                              if (!res.ok) toast.error(res.error);
                              else {
                                toast.success("Status updated");
                                router.refresh();
                              }
                            }}
                          >
                            <option value="open">Open</option>
                            <option value="in_quoting">In Quoting</option>
                            <option value="ordered">Ordered</option>
                            <option value="fulfilled">Fulfilled</option>
                            <option value="cancelled">Cancelled</option>
                          </NativeSelect>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="procurement" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardContent className="p-5">
                <SectionTitle
                  action={
                    <Link href="/quotes" className="text-xs font-medium text-emerald-700 hover:underline">
                      <FileSpreadsheet className="inline h-3.5 w-3.5 mr-1" /> Quote Intelligence
                    </Link>
                  }
                >
                  Quotation Sessions ({sessions.length})
                </SectionTitle>
                {sessions.length === 0 ? (
                  <p className="py-4 text-xs text-slate-500">No quotation sessions linked to this project yet.</p>
                ) : (
                  <div className="divide-y text-xs">
                    {sessions.map((s) => (
                      <Link key={s.id} href={`/quotes/${s.id}`} className="flex items-center justify-between py-2.5 hover:bg-slate-50 -mx-2 px-2 rounded-md">
                        <div>
                          <div className="font-medium text-slate-900">{s.title}</div>
                          <div className="text-slate-500">{s.category || "General"} · {formatDate(s.created_at)}</div>
                        </div>
                        <StatusBadge status={s.status} />
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <SectionTitle
                  action={
                    <Link href="/purchase" className="text-xs font-medium text-emerald-700 hover:underline">
                      Purchase Management
                    </Link>
                  }
                >
                  Purchase Orders ({purchaseOrders.length})
                </SectionTitle>
                {purchaseOrders.length === 0 ? (
                  <p className="py-4 text-xs text-slate-500">No purchase orders linked to this project yet.</p>
                ) : (
                  <div className="divide-y text-xs">
                    {purchaseOrders.map((po) => (
                      <Link key={po.id} href={`/purchase/orders/${po.id}`} className="flex items-center justify-between py-2.5 hover:bg-slate-50 -mx-2 px-2 rounded-md">
                        <div>
                          <span className="font-mono font-semibold text-emerald-700">{po.po_number}</span>
                          <span className="ml-2 text-slate-600">{po.supplier?.name ?? "Supplier"}</span>
                          <div className="text-slate-500">{formatCurrency(po.total_amount as number, currency)} · Due {formatDate(po.expected_delivery_date)}</div>
                        </div>
                        <StatusBadge status={po.status} />
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="sitepulse" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardContent className="p-5">
                <SectionTitle
                  action={
                    <Link href={`/sitepulse?project=${project.id}`} className="text-xs font-medium text-emerald-700 hover:underline">
                      Upload Photos →
                    </Link>
                  }
                >
                  Recent Site Photos ({photos.length})
                </SectionTitle>
                {photos.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">No site photos uploaded for this project yet.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {photos.slice(0, 6).map((ph) => (
                      <Link key={ph.id} href={`/sitepulse?project=${project.id}`} className="group relative overflow-hidden rounded-lg border bg-slate-100 aspect-square">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/api/site-photos/${ph.id}`} alt={ph.caption || ph.file_name} className="h-full w-full object-cover transition-transform group-hover:scale-105" />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-2 text-[10px] text-white">
                          <div className="truncate font-medium">{titleCase(ph.work_category)}</div>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <SectionTitle
                  action={
                    <Link href={`/sitepulse?project=${project.id}&tab=reports`} className="text-xs font-medium text-emerald-700 hover:underline">
                      All Daily Reports →
                    </Link>
                  }
                >
                  Recent Daily Progress Reports ({reports.length})
                </SectionTitle>
                {reports.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">No daily site reports submitted yet.</p>
                ) : (
                  <div className="divide-y text-xs">
                    {reports.map((rep) => (
                      <div key={rep.id} className="py-2.5 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900">{formatDate(rep.report_date)}</span>
                          <StatusBadge status={rep.status} />
                        </div>
                        <p className="line-clamp-2 text-slate-600">{rep.work_completed}</p>
                        {rep.delays_issues && <p className="text-amber-700">Issues: {rep.delays_issues}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="team">
          <Card>
            <CardContent className="p-5 space-y-4">
              <SectionTitle>Project Team &amp; Access Control</SectionTitle>
              <p className="text-xs text-slate-500">
                Only organization admins and employees assigned to this project can view or submit its procurement records, photos, and daily reports.
              </p>
              {canManage && <AssignMemberForm projectId={project.id} orgMembers={orgMembers} />}
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead>Project Role</TableHead>
                    {canManage && <TableHead className="text-right">Action</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {projectMembers.map((pm) => (
                    <TableRow key={pm.id}>
                      <TableCell>
                        <div className="font-medium text-slate-900">{pm.profile?.full_name || pm.profile?.email?.split("@")[0] || "Member"}</div>
                        <div className="text-xs text-slate-500">{pm.profile?.email || "—"}</div>
                      </TableCell>
                      <TableCell><Badge variant="outline">{titleCase(pm.role)}</Badge></TableCell>
                      {canManage && (
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              const res = await removeProjectMemberAction(project.id, pm.id);
                              if (!res.ok) toast.error(res.error);
                              else {
                                toast.success("Member removed");
                                router.refresh();
                              }
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-slate-400 hover:text-red-600" />
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function AssignMemberForm({
  projectId,
  orgMembers,
}: {
  projectId: string;
  orgMembers: { user_id: string; profile?: { full_name: string | null; email: string | null } | null }[];
}) {
  const router = useRouter();
  const [userId, setUserId] = React.useState(orgMembers[0]?.user_id ?? "");
  const [role, setRole] = React.useState<ProjectRole>("site_engineer");
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) return;
    setBusy(true);
    try {
      const res = await assignProjectMemberAction({ project_id: projectId, user_id: userId, role });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Member assigned to project");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <div className="min-w-[200px] flex-1">
        <Field label="Organization Member">
          <NativeSelect value={userId} onChange={(e) => setUserId(e.target.value)}>
            {orgMembers.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.profile?.full_name || m.profile?.email || m.user_id.slice(0, 8)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <div className="w-48">
        <Field label="Project Role">
          <NativeSelect value={role} onChange={(e) => setRole(e.target.value as ProjectRole)}>
            <option value="project_manager">Project Manager</option>
            <option value="site_engineer">Site Engineer</option>
            <option value="procurement">Procurement</option>
            <option value="viewer">Viewer</option>
          </NativeSelect>
        </Field>
      </div>
      <Button type="submit" size="sm" loading={busy}>Assign</Button>
    </form>
  );
}

function NewRequestDialog({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [form, setForm] = React.useState({
    title: "",
    category: "Steel",
    quantity: "",
    unit: "units",
    estimated_budget: "",
    needed_by: "",
    priority: "medium" as "low" | "medium" | "high" | "urgent",
    description: "",
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createProcurementRequestAction({
        project_id: projectId,
        title: form.title,
        category: form.category || null,
        quantity: form.quantity ? Number(form.quantity) : null,
        unit: form.unit || null,
        estimated_budget: form.estimated_budget ? Number(form.estimated_budget) : null,
        needed_by: form.needed_by || null,
        priority: form.priority,
        description: form.description || null,
      });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Procurement request created");
        setOpen(false);
        setForm({ title: "", category: "Steel", quantity: "", unit: "units", estimated_budget: "", needed_by: "", priority: "medium", description: "" });
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="h-3.5 w-3.5" /> New Request
        </Button>
      </DialogTrigger>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>New Project Procurement Request</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Requirement Title" required>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required placeholder="e.g. 12mm TMT Steel Bars for Foundation" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category">
              <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            </Field>
            <Field label="Priority">
              <NativeSelect value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as "low" | "medium" | "high" | "urgent" })}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </NativeSelect>
            </Field>
            <Field label="Quantity">
              <Input type="number" step="any" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
            </Field>
            <Field label="Unit">
              <Input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
            </Field>
            <Field label="Estimated Budget">
              <Input type="number" step="any" value={form.estimated_budget} onChange={(e) => setForm({ ...form, estimated_budget: e.target.value })} />
            </Field>
            <Field label="Needed By">
              <Input type="date" value={form.needed_by} onChange={(e) => setForm({ ...form, needed_by: e.target.value })} />
            </Field>
          </div>
          <Field label="Notes / Specifications">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Create Request</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
