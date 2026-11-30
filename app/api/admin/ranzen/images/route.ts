import { NextRequest } from "next/server";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { authorizeRanzen, failure, json } from "@/lib/ranzen/http";
import { repository } from "@/lib/ranzen/storage";
import { RanzenError } from "@/lib/ranzen/domain";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    const actor = await authorizeRanzen(request);
    if (Number(request.headers.get("content-length")) > 5500000) throw new RanzenError("Bild ist zu groß (maximal 5 MB).", 413);
    const file = (await request.formData()).get("image");
    if (!(file instanceof File) || !["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 5000000 || file.size === 0)
      throw new RanzenError("Bitte ein PNG-, JPEG- oder WebP-Bild mit höchstens 5 MB wählen.");
    let buffer: Buffer;
    try {
      buffer = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 16000000 })
        .rotate().resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
    } catch { throw new RanzenError("Das Bild konnte nicht sicher verarbeitet werden."); }
    if (buffer.length > 2000000) throw new RanzenError("Bild enthält zu viele Daten. Bitte kleineres Bild wählen.");
    const id = randomUUID();
    await (await repository()).saveImage({ id, content_type: "image/webp", content_base64: buffer.toString("base64"), created_by: actor });
    return json({ url: "/api/ranzenmesse/images/" + id });
  } catch (error) { return failure(error); }
}
