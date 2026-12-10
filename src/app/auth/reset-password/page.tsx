"use client";

import { AuthShell } from "@/components/auth/auth-shell";
import { AuthForm, FormMessage, SubmitButton } from "@/components/auth/auth-form";
import { Field, Input } from "@/components/ui/input";
import { resetPasswordAction } from "@/lib/actions/auth";

export default function ResetPasswordPage() {
  return (
    <AuthShell title="Choose a new password" subtitle="You're signed in via a recovery link. Set a new password to continue.">
      <AuthForm action={resetPasswordAction}>
        {(state) => (
          <>
            <FormMessage state={state} />
            <Field label="New password" htmlFor="password">
              <Input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
            </Field>
            <Field label="Confirm password" htmlFor="confirm">
              <Input id="confirm" name="confirm" type="password" required minLength={8} autoComplete="new-password" />
            </Field>
            <SubmitButton>Update password</SubmitButton>
          </>
        )}
      </AuthForm>
    </AuthShell>
  );
}
