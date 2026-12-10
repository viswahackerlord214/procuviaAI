import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";
import { requireOrgPage } from "@/lib/auth/context";
import { PageHeader, EmptyState, StatusBadge } from "@/components/ui/blocks";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";
import { NewSessionButton } from "./new-session-dialog";

export default async function QuotesPage() {
  const ctx = await requireOrgPage();
  const [{ data: sessions }, { data: projects }] = await Promise.all([
    ctx.supabase
      .from("comparison_sessions")
      .select("*, quotations(id)")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false }),
    ctx.supabase.from("projects").select("id, name").eq("organization_id", ctx.org.id).order("name"),
  ]);
  const projectOptions = (projects ?? []) as { id: string; name: string }[];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Quote Intelligence"
        title="Quotation Comparison Sessions"
        description="Upload supplier quotations (PDF, Excel, CSV, Images), normalize products, compare landed costs, and generate explainable supplier recommendations."
        actions={ctx.canWrite && <NewSessionButton projects={projectOptions} />}
      />

      {(sessions ?? []).length === 0 ? (
        <EmptyState
          icon={FileSpreadsheet}
          title="No quotation sessions yet"
          description="Create a comparison session to upload and analyze multiple supplier quotations side by side."
          action={ctx.canWrite && <NewSessionButton projects={projectOptions} />}
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Session Title</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Project</TableHead>
                <TableHead className="text-right">Quotations</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(sessions ?? []).map((s) => {
                const count = Array.isArray(s.quotations) ? s.quotations.length : 0;
                return (
                  <TableRow key={s.id}>
                    <TableCell>
                      <Link href={`/quotes/${s.id}`} className="font-medium text-slate-900 hover:text-emerald-700 hover:underline">
                        {s.title}
                      </Link>
                      {s.description && <div className="truncate max-w-md text-xs text-slate-500">{s.description}</div>}
                    </TableCell>
                    <TableCell className="text-xs">{s.category || "—"}</TableCell>
                    <TableCell className="text-xs">{s.project || "—"}</TableCell>
                    <TableCell className="text-right tabular font-medium">{count}</TableCell>
                    <TableCell><StatusBadge status={s.status} /></TableCell>
                    <TableCell className="text-xs text-slate-500">{formatDate(s.created_at)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
