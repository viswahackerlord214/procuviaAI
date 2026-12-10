"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { runEvaluationSuiteAction } from "@/lib/actions/evals";

export function EvalRunnerButton() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);

  async function run() {
    setBusy(true);
    try {
      const res = await runEvaluationSuiteAction();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Evaluation complete: ${res.data.passed}/${res.data.total} cases passed`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button size="sm" onClick={run} loading={busy}>
      <Play className="h-3.5 w-3.5" /> Run Evaluation Suite
    </Button>
  );
}
