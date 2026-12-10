"use client";

import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { AuthForm, FormMessage, SubmitButton } from "@/components/auth/auth-form";
import { Field, Input } from "@/components/ui/input";
import { forgotPasswordAction } from "@/lib/actions/auth";

export default function ForgotPasswordPage() {
  return (
    <AuthShell
      title="Reset your password"
      subtitle="We'll email you a secure link to set a new password."
      footer={
        <Link href="/login" className="font-medium text-emerald-700 hover:underline">
          Back to sign in
        </Link>
      }
    >
      <AuthForm action={forgotPasswordAction}>
        {(state) => (
          <>
            <FormMessage state={state} />
            <Field label="Work email" htmlFor="email">
              <Input id="email" name="email" type="email" required autoComplete="email" />
            </Field>
            <SubmitButton>Send reset link</SubmitButton>
          </>
        )}
      </AuthForm>
    </AuthShell>
  );
}
