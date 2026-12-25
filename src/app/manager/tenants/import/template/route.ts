import { getUser } from "@/lib/auth";
import { kampalaToday } from "@/lib/format";
import { tenantSheet } from "@/lib/tenant-import";

export const dynamic = "force-dynamic";

/** The Excel sheet to fill in, listing the units that are empty right now. */
export async function GET() {
  const me = await getUser();
  if (me?.role !== "manager") return new Response("Not found", { status: 404 });
  return new Response(await tenantSheet(), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="CasaVilla-tenants-${kampalaToday()}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
