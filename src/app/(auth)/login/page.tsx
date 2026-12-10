"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { AuthForm, FormMessage, SubmitButton } from "@/components/auth/auth-form";
import { Field, Input } from "@/components/ui/input";
import { signInAction } from "@/lib/actions/auth";

function LoginForm() {
  const params = useSearchParams();
  const callbackError = params.get("error") === "auth_callback";
  return (
    <AuthForm action={signInAction}>
      {(state) => (
        <>
          <input type="hidden" name="next" value={params.get("next") ?? "/dashboard"} />
          {callbackError && !state && <FormMessage state={{ error: "That link is invalid or has expired. Please try again." }} />}
          <FormMessage state={state} />
          <Field label="Work email" htmlFor="email">
            <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@company.com" />
          </Field>
          <Field label="Password" htmlFor="password">
            <Input id="password" name="password" type="password" autoComplete="current-password" required minLength={8} />
          </Field>
          <div className="flex justify-end">
            <Link href="/forgot-password" className="text-xs font-medium text-emerald-700 hover:underline">
              Forgot password?
            </Link>
          </div>
          <SubmitButton>Sign in</SubmitButton>
        </>
      )}
    </AuthForm>
  );
}

export default function LoginPage() {
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to your Procuvia workspace."
      footer={
        <>
          New to Procuvia?{" "}
          <Link href="/signup" className="font-medium text-emerald-700 hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
