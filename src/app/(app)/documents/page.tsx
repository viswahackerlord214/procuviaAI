import { FolderOpen } from "lucide-react";
import { requireOrgPage } from "@/lib/auth/context";
import { PageHeader, EmptyState, StatusBadge } from "@/components/ui/blocks";
import { Card, Badge } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/utils";

export default async function DocumentsPage() {
  const ctx = await requireOrgPage();
  const { data: docs } = await ctx.supabase
    .from("documents")
    .select("*")
    .eq("organization_id", ctx.org.id)
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Documents"
        title="Document Vault"
        description="All uploaded quotations, invoices, goods receipts, and supplier documents stored privately per organization."
      />

      {(docs ?? []).length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="No documents uploaded yet"
          description="Upload a quotation PDF, Excel, CSV, or image inside Quote Intelligence to see it stored and indexed here."
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>File Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>MIME</TableHead>
                <TableHead className="text-right">Size</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Uploaded</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(docs ?? []).map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium text-slate-900">{d.file_name}</TableCell>
                  <TableCell><Badge variant="outline">{d.doc_type}</Badge></TableCell>
                  <TableCell className="font-mono text-xs text-slate-500">{d.mime_type}</TableCell>
                  <TableCell className="text-right tabular text-xs">{(d.size_bytes / 1024).toFixed(1)} KB</TableCell>
                  <TableCell><StatusBadge status={d.status} /></TableCell>
                  <TableCell className="text-xs text-slate-500">{formatDateTime(d.created_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
