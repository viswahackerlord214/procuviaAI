"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseOrThrow, requireOrg, safeAction, unwrap } from "@/lib/auth/context";
import { audit } from "@/lib/services/audit";

const supplierSchema = z.object({
  name: z.string().trim().min(1, "Supplier name is required").max(200),
  company_name: z.string().trim().max(200).nullable().optional(),
  contact_person: z.string().trim().max(120).nullable().optional(),
  email: z.string().trim().email("Invalid email").or(z.literal("")).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  address: z.string().trim().max(400).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  country: z.string().trim().max(80).nullable().optional(),
  categories: z.array(z.string().trim().min(1)).default([]),
  tax_id: z.string().trim().max(60).nullable().optional(),
  payment_terms: z.string().trim().max(100).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(["active", "inactive", "blocked"]).default("active"),
});

export async function createSupplierAction(input: z.infer<typeof supplierSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const data = parseOrThrow(supplierSchema, input);
    const row = unwrap(
      await ctx.supabase
        .from("suppliers")
        .insert({
          organization_id: ctx.org.id,
          name: data.name,
          company_name: data.company_name || null,
          contact_person: data.contact_person || null,
          email: data.email || null,
          phone: data.phone || null,
          address: data.address || null,
          city: data.city || null,
          country: data.country || null,
          categories: data.categories,
          tax_id: data.tax_id || null,
          payment_terms: data.payment_terms || null,
          notes: data.notes || null,
          status: data.status,
          created_by: ctx.user.id,
        })
        .select("*")
        .single(),
      "Create supplier",
    );
    await audit(ctx, "supplier.created", "supplier", row.id, { name: data.name });
    revalidatePath("/suppliers");
    return row;
  }, "Supplier added");
}

export async function updateSupplierAction(id: string, input: z.infer<typeof supplierSchema>) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    const data = parseOrThrow(supplierSchema, input);
    unwrap(
      await ctx.supabase
        .from("suppliers")
        .update({
          name: data.name,
          company_name: data.company_name || null,
          contact_person: data.contact_person || null,
          email: data.email || null,
          phone: data.phone || null,
          address: data.address || null,
          city: data.city || null,
          country: data.country || null,
          categories: data.categories,
          tax_id: data.tax_id || null,
          payment_terms: data.payment_terms || null,
          notes: data.notes || null,
          status: data.status,
        })
        .eq("id", id)
        .eq("organization_id", ctx.org.id),
      "Update supplier",
    );
    await audit(ctx, "supplier.updated", "supplier", id, { name: data.name });
    revalidatePath("/suppliers");
    revalidatePath(`/suppliers/${id}`);
    return { id };
  }, "Supplier updated");
}

export async function deleteSupplierAction(id: string) {
  return safeAction(async () => {
    const ctx = await requireOrg("write");
    unwrap(await ctx.supabase.from("suppliers").delete().eq("id", id).eq("organization_id", ctx.org.id), "Delete supplier");
    await audit(ctx, "supplier.deleted", "supplier", id);
    revalidatePath("/suppliers");
    return { id };
  }, "Supplier deleted");
}
