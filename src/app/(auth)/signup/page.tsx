"use client";

import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { AuthForm, FormMessage, SubmitButton } from "@/components/auth/auth-form";
import { Field, Input } from "@/components/ui/input";
import { signUpAction } from "@/lib/actions/auth";

export default function SignupPage() {
  return (
    <AuthShell
      title="Create your account"
      subtitle="Start running procurement on evidence, not guesswork."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-emerald-700 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <AuthForm action={signUpAction}>
        {(state) => (
          <>
            <FormMessage state={state} />
            <Field label="Full name" htmlFor="fullName">
              <Input id="fullName" name="fullName" required minLength={2} autoComplete="name" placeholder="Priya Sharma" />
            </Field>
            <Field label="Work email" htmlFor="email">
              <Input id="email" name="email" type="email" required autoComplete="email" placeholder="you@company.com" />
            </Field>
            <Field label="Password" htmlFor="password" hint="At least 8 characters.">
              <Input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
            </Field>
            <SubmitButton>Create account</SubmitButton>
          </>
        )}
      </AuthForm>
    </AuthShell>
  );
}
