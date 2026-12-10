"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PageHeader, SectionTitle } from "@/components/ui/blocks";
import { Card, CardContent, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AppRole, Organization, Profile } from "@/lib/types";
import { titleCase, toNumber } from "@/lib/utils";
import { inviteMemberAction, updateMemberRoleAction, updateOrganizationAction, updateProfileAction } from "@/lib/actions/organizations";

export function SettingsClient({
  org,
  profile,
  role,
  isAdmin,
  members,
  aiConfigured,
  aiProvider,
  aiModel,
  aiFallbackLabel,
}: {
  org: Organization;
  profile: Profile | null;
  role: AppRole;
  isAdmin: boolean;
  canWrite?: boolean;
  members: { id: string; user_id: string; role: AppRole; profile?: { full_name: string | null; email: string | null } | null }[];
  aiConfigured: boolean;
  aiProvider: string;
  aiModel: string;
  aiFallbackLabel?: string | null;
}) {
  const router = useRouter();
  const [orgForm, setOrgForm] = React.useState({
    name: org.name,
    industry: org.industry ?? "",
    country: org.country ?? "India",
    currency: org.currency,
    default_tax_rate: String(toNumber(org.default_tax_rate) ?? 18),
    tax_id: org.tax_id ?? "",
    address: org.address ?? "",
  });
  const [profForm, setProfForm] = React.useState({
    full_name: profile?.full_name ?? "",
    job_title: profile?.job_title ?? "",
  });
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<AppRole>("procurement_manager");
  const [busy, setBusy] = React.useState(false);

  async function saveOrg(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await updateOrganizationAction({ ...orgForm, default_tax_rate: Number(orgForm.default_tax_rate) || 0 });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Organization settings saved");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await updateProfileAction(profForm);
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Profile updated");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const res = await inviteMemberAction({ email: inviteEmail, role: inviteRole });
    if (!res.ok) toast.error(res.error);
    else {
      toast.success(res.message || "Invitation sent");
      setInviteEmail("");
      router.refresh();
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Settings"
        title="Organization & Account Settings"
        description="Manage workspace configuration, role-based team access, and AI provider status."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardContent className="p-5">
            <SectionTitle>Organization Settings</SectionTitle>
            <form onSubmit={saveOrg} className="space-y-4">
              <Field label="Organization Name" required>
                <Input value={orgForm.name} onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })} disabled={!isAdmin} required />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Industry">
                  <Input value={orgForm.industry} onChange={(e) => setOrgForm({ ...orgForm, industry: e.target.value })} disabled={!isAdmin} />
                </Field>
                <Field label="Currency">
                  <NativeSelect value={orgForm.currency} onChange={(e) => setOrgForm({ ...orgForm, currency: e.target.value })} disabled={!isAdmin}>
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </NativeSelect>
                </Field>
                <Field label="Default Tax %">
                  <Input type="number" value={orgForm.default_tax_rate} onChange={(e) => setOrgForm({ ...orgForm, default_tax_rate: e.target.value })} disabled={!isAdmin} />
                </Field>
                <Field label="Tax ID / GSTIN">
                  <Input value={orgForm.tax_id} onChange={(e) => setOrgForm({ ...orgForm, tax_id: e.target.value })} disabled={!isAdmin} />
                </Field>
              </div>
              {isAdmin && (
                <Button type="submit" size="sm" loading={busy}>Save Organization</Button>
              )}
            </form>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardContent className="p-5">
              <SectionTitle>Your Profile</SectionTitle>
              <form onSubmit={saveProfile} className="space-y-4">
                <Field label="Full Name" required>
                  <Input value={profForm.full_name} onChange={(e) => setProfForm({ ...profForm, full_name: e.target.value })} required />
                </Field>
                <Field label="Job Title">
                  <Input value={profForm.job_title} onChange={(e) => setProfForm({ ...profForm, job_title: e.target.value })} placeholder="Head of Procurement" />
                </Field>
                <div className="flex items-center justify-between">
                  <Badge variant="outline">Your Role: {titleCase(role)}</Badge>
                  <Button type="submit" size="sm" loading={busy}>Update Profile</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5 space-y-2 text-xs">
              <SectionTitle>AI Provider Configuration</SectionTitle>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Status</span>
                <Badge variant={aiConfigured ? "success" : "warning"}>{aiConfigured ? "Connected" : "Deterministic Mode"}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Primary Model</span>
                <span className="font-mono text-slate-900">{aiConfigured ? `${aiProvider} · ${aiModel}` : "None (configure in .env.local)"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Fallback Model</span>
                <span className="font-mono text-slate-900">{aiFallbackLabel || "None configured"}</span>
              </div>
              <p className="pt-1 text-slate-500">
                Priority order: <strong>NVIDIA Nemotron</strong> (<code>NVIDIA_API_KEY</code>) as primary → automatic fallback to <strong>Google Gemini</strong> (<code>GEMINI_API_KEY</code>).
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Team Members */}
      <Card>
        <CardContent className="p-5 space-y-4">
          <SectionTitle>Team Members &amp; Role-Based Access</SectionTitle>
          {isAdmin && (
            <form onSubmit={invite} className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[200px]">
                <Field label="Invite by email">
                  <Input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required placeholder="colleague@company.com" />
                </Field>
              </div>
              <div className="w-48">
                <Field label="Role">
                  <NativeSelect value={inviteRole} onChange={(e) => setInviteRole(e.target.value as AppRole)}>
                    <option value="admin">Admin</option>
                    <option value="procurement_manager">Procurement Manager</option>
                    <option value="viewer">Viewer</option>
                  </NativeSelect>
                </Field>
              </div>
              <Button type="submit" size="sm">Invite Member</Button>
            </form>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-medium">{m.profile?.full_name || "Member"}</TableCell>
                  <TableCell className="text-xs text-slate-500">{m.profile?.email || "—"}</TableCell>
                  <TableCell>
                    {isAdmin ? (
                      <NativeSelect
                        className="h-8 w-44 text-xs"
                        value={m.role}
                        onChange={async (e) => {
                          const res = await updateMemberRoleAction(m.id, e.target.value as AppRole);
                          if (!res.ok) toast.error(res.error);
                          else {
                            toast.success("Role updated");
                            router.refresh();
                          }
                        }}
                      >
                        <option value="admin">Admin</option>
                        <option value="procurement_manager">Procurement Manager</option>
                        <option value="viewer">Viewer</option>
                      </NativeSelect>
                    ) : (
                      <Badge variant="outline">{titleCase(m.role)}</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
