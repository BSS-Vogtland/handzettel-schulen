import { redirect } from "next/navigation";
import { authorizeRanzen } from "@/lib/ranzen/http";
import { localPreview } from "@/lib/ranzen/storage";
import RanzenAdmin from "@/components/ranzen/RanzenAdmin";
import RanzenShell from "@/components/ranzen/RanzenShell";
export const dynamic = "force-dynamic";
export const metadata = { title: "Ranzensortiment verwalten", robots: { index: false, follow: false } };
export default async function RanzenAdminPage() {
  try { await authorizeRanzen(); } catch { redirect("/admin/login?next=/admin/ranzen"); }
  return <RanzenShell admin preview={localPreview()}><RanzenAdmin/></RanzenShell>;
}
