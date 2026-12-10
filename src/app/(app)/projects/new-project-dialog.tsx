"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { createProjectAction } from "@/lib/actions/projects";
import type { ProjectStatus, ProjectType } from "@/lib/types";

export function NewProjectButton({ members }: { members: { id: string; label: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [form, setForm] = React.useState({
    name: "",
    code: "",
    project_type: "civil" as ProjectType,
    location: "",
    client_name: "",
    project_manager_id: "",
    start_date: "",
    end_date: "",
    approved_budget: "0",
    status: "active" as ProjectStatus,
    description: "",
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createProjectAction({
        ...form,
        project_manager_id: form.project_manager_id || null,
        start_date: form.start_date || null,
        end_date: form.end_date || null,
        approved_budget: Number(form.approved_budget) || 0,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Project created");
      setOpen(false);
      router.push(`/projects/${res.data.id}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="h-4 w-4" /> New Project
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Create Project</DialogTitle>
          <DialogDescription>Set up a project workspace for budgets, procurement, site photos, and daily progress reports.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Project Name" required>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder="e.g. Metro Commercial Tower" />
            </Field>
            <Field label="Project Code">
              <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="PRJ-2026-01" />
            </Field>
            <Field label="Project Type">
              <NativeSelect value={form.project_type} onChange={(e) => setForm({ ...form, project_type: e.target.value as ProjectType })}>
                <option value="civil">Civil</option>
                <option value="commercial">Commercial</option>
                <option value="infrastructure">Infrastructure</option>
                <option value="electrical">Electrical</option>
                <option value="residential">Residential</option>
                <option value="industrial">Industrial</option>
                <option value="other">Other</option>
              </NativeSelect>
            </Field>
            <Field label="Status">
              <NativeSelect value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProjectStatus })}>
                <option value="planning">Planning</option>
                <option value="active">Active</option>
                <option value="on_hold">On Hold</option>
                <option value="completed">Completed</option>
              </NativeSelect>
            </Field>
            <Field label="Client Name">
              <Input value={form.client_name} onChange={(e) => setForm({ ...form, client_name: e.target.value })} placeholder="Client organization" />
            </Field>
            <Field label="Location">
              <Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="City / Site address" />
            </Field>
            <Field label="Approved Budget">
              <Input type="number" step="any" min="0" value={form.approved_budget} onChange={(e) => setForm({ ...form, approved_budget: e.target.value })} />
            </Field>
            <Field label="Project Manager">
              <NativeSelect value={form.project_manager_id} onChange={(e) => setForm({ ...form, project_manager_id: e.target.value })}>
                <option value="">Assign to me</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Start Date">
              <Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
            </Field>
            <Field label="End Date">
              <Input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
            </Field>
          </div>
          <Field label="Description">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Create Project</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
