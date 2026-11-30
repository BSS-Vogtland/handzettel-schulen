import { redirect } from "next/navigation";
import { authorizeRanzen } from "@/lib/ranzen/http";
import { localPreview } from "@/lib/ranzen/storage";
import RanzenOrders from "@/components/ranzen/RanzenOrders";
import RanzenShell from "@/components/ranzen/RanzenShell";
export const dynamic = "force-dynamic";
export const metadata = { title: "Ranzenmesse – Gespeicherte Aufträge", robots: { index: false, follow: false } };
export default async function RanzenOrdersPage({ searchParams }: { searchParams: Promise<{ id?: string | string[] }> }) {
  try { await authorizeRanzen(); } catch { redirect("/admin/login?next=/admin/ranzen/auftraege"); }
  const { id } = await searchParams;
  const orderId = Array.isArray(id) ? id[0] : id;
  return <RanzenShell preview={localPreview()}><RanzenOrders key={orderId ?? "list"} orderId={orderId} /></RanzenShell>;
}
