import { isLexwareCronRequestAuthorized } from "@/app/lib/cron/cronAuthorization";
import { failure, json } from "@/lib/ranzen/http";
import { processRanzenMail, ranzenMailMode } from "@/lib/ranzen/mail-server";
import { repository } from "@/lib/ranzen/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.RANZEN_MAIL_CRON_SECRET || process.env.CRON_SECRET;
  if (!isLexwareCronRequestAuthorized(request, { CRON_SECRET: secret })) return json({ error: "Nicht autorisiert." }, 401);
  if (ranzenMailMode() === "preview") return json({ mode: "preview", outcomes: [] });
  try {
    const outcomes = await processRanzenMail(await repository());
    return json({ mode: ranzenMailMode(), outcomes });
  } catch (error) { return failure(error); }
}
