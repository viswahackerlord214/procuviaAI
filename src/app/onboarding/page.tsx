import { redirect } from "next/navigation";
import { getOrgContext, getUser } from "@/lib/auth/context";
import { OnboardingClient } from "./onboarding-client";

export default async function OnboardingPage() {
  const u = await getUser();
  if (!u) redirect("/login");
  const ctx = await getOrgContext();
  if (ctx) redirect("/dashboard");

  return <OnboardingClient userEmail={u.user.email ?? ""} />;
}
