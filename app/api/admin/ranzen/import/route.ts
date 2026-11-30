import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import prepared from "@/data/ranzen/source-review.json";
import { authorizeRanzen, failure, json, readJson } from "@/lib/ranzen/http";
import { repository } from "@/lib/ranzen/storage";
import { RanzenError } from "@/lib/ranzen/domain";
import { importRows, parseCsv, IMPORT_TEMPLATE, type ReviewSource } from "@/lib/ranzen/import";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET() {
  try {
    await authorizeRanzen();
    return new NextResponse("\uFEFF" + IMPORT_TEMPLATE, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="Ranzen-Importvorlage.csv"', "Cache-Control": "no-store" } });
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    const actor = await authorizeRanzen(request);
    const input = z.object({
      revision: z.number().int().min(0), preview: z.boolean(), bundled: z.boolean().optional(), csv: z.string().max(2000000).optional(),
    }).strict().parse(await readJson(request));
    if (Boolean(input.bundled) === Boolean(input.csv)) throw new RanzenError("Entweder vorbereitete Prüfliste oder eine CSV-Datei wählen.");
    const store = await repository(), current = await store.catalog();
    if (current.revision !== input.revision) throw new RanzenError("Katalog wurde inzwischen geändert. Importvorschau erneut erstellen.", 409);
    const source = prepared as ReviewSource;
    const rows = input.bundled ? source.drafts.map(d => d.source) : parseCsv(input.csv!);
    const result = importRows(rows, current.data, source);
    const report = { rows: rows.length, added: result.added, skipped: result.skipped, excluded: result.excluded, warnings: result.warnings };
    if (input.preview) return json({ report, revision: current.revision });
    const saved = result.added || result.excluded ? await store.saveCatalog(current.revision, result.catalog, actor) : current;
    return json({ report, ...saved });
  } catch (error) { return failure(error); }
}
