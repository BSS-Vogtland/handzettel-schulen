import { authorizeRanzen, failure, json } from "@/lib/ranzen/http";
import { publicCatalog } from "@/lib/ranzen/domain";
import { repository } from "@/lib/ranzen/storage";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await authorizeRanzen();
    const current = await (await repository()).catalog();
    return json({ ...current, data: publicCatalog(current.data) });
  } catch (error) { return failure(error); }
}
