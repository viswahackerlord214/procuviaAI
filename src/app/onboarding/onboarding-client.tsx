"use client";

import * as React from "react";
import { Building2 } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/brand/logo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { createOrganizationAction } from "@/lib/actions/organizations";

export function OnboardingClient({ userEmail }: { userEmail: string }) {
  const [name, setName] = React.useState("");
  const [industry, setIndustry] = React.useState("Construction & Infrastructure");
  const [country, setCountry] = React.useState("India");
  const [currency, setCurrency] = React.useState("INR");
  const [busy, setBusy] = React.useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createOrganizationAction({ name, industry, country, currency });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Workspace created");
      window.location.assign("/dashboard");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-background px-6 py-12">
      <div className="mx-auto max-w-xl space-y-6">
        <div className="flex items-center justify-between">
          <Logo />
          <span className="text-xs text-slate-500">{userEmail}</span>
        </div>

        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Create your organization</h1>
          <p className="mt-1 text-sm text-slate-500">
            Every organization in Procuvia has isolated suppliers, quotations, purchase orders, invoices, and AI conversations.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-emerald-600" /> Organization details
            </CardTitle>
            <CardDescription>You will be assigned the Admin role for this workspace.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <Field label="Company / Organization name" htmlFor="name" required>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Acme Infrastructure Pvt Ltd"
                  required
                  minLength={2}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Industry" htmlFor="industry">
                  <Input id="industry" value={industry} onChange={(e) => setIndustry(e.target.value)} />
                </Field>
                <Field label="Country" htmlFor="country">
                  <Input id="country" value={country} onChange={(e) => setCountry(e.target.value)} />
                </Field>
              </div>
              <Field label="Base currency" htmlFor="currency">
                <NativeSelect id="currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  <option value="INR">INR — Indian Rupee (₹)</option>
                  <option value="USD">USD — US Dollar ($)</option>
                  <option value="EUR">EUR — Euro (€)</option>
                  <option value="GBP">GBP — British Pound (£)</option>
                  <option value="AED">AED — UAE Dirham</option>
                </NativeSelect>
              </Field>
              <div className="pt-2">
                <Button type="submit" className="w-full" loading={busy}>
                  Create workspace
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
