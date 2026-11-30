import { redirect } from "next/navigation";
import { authorizeRanzen } from "@/lib/ranzen/http";
import { localPreview } from "@/lib/ranzen/storage";
import RanzenCheckout from "@/components/ranzen/RanzenCheckout";
import RanzenShell from "@/components/ranzen/RanzenShell";
export const dynamic = "force-dynamic";
export const metadata = { title: "Ranzenmesse – Auswahl als Entwurf", robots: { index: false, follow: false } };
export default async function RanzenCheckoutPage() {
  try { await authorizeRanzen(); } catch { redirect("/admin/login?next=/ranzenmesse/abschluss"); }
  return <RanzenShell preview={localPreview()}><RanzenCheckout/></RanzenShell>;
}
