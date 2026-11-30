import { redirect } from "next/navigation";
import { authorizeRanzen } from "@/lib/ranzen/http";
import { localPreview } from "@/lib/ranzen/storage";
import RanzenMesse from "@/components/ranzen/RanzenMesse";
import RanzenShell from "@/components/ranzen/RanzenShell";
export const dynamic = "force-dynamic";
export const metadata = { title: "Ranzenmesse – Auswahl als Entwurf", robots: { index: false, follow: false } };
export default async function RanzenMessePage() {
  try { await authorizeRanzen(); } catch { redirect("/admin/login?next=/ranzenmesse"); }
  return <RanzenShell preview={localPreview()}><RanzenMesse/></RanzenShell>;
}
