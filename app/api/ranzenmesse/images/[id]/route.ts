import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRanzen, failure } from "@/lib/ranzen/http";
import { repository } from "@/lib/ranzen/storage";
import { RanzenError } from "@/lib/ranzen/domain";
export const runtime = "nodejs";
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    await authorizeRanzen();
    const { id } = await context.params;
    const image = await (await repository()).image(z.uuid().parse(id));
    if (!image) throw new RanzenError("Bild nicht gefunden.", 404);
    return new NextResponse(Buffer.from(image.content_base64, "base64"), {
      headers: { "Content-Type": image.content_type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" },
    });
  } catch (error) { return failure(error); }
}
