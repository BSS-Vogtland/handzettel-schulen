export type MailKind = "confirmation" | "pickup";
export type MailMode = "preview" | "test" | "smtp";
export type MailStatus = "preview" | "queued" | "processing" | "handed" | "failed" | "unknown" | "held";
export type MailContent = { subject: string; text: string; html: string; sender: string; replyTo?: string; messageId?: string };
export type MailHistory = { action: string; at: string; actor?: string; reason?: string | null; number?: number; providerId?: string };
export type MailView = {
  id: string; kind: MailKind; mode: MailMode; status: MailStatus; recipient: string; original: boolean;
  actor: string; created_at: string; attempts: number; last_attempt_at: string | null; last_error: string | null;
  provider_id: string | null; history: MailHistory[]; content: MailContent;
};
export const mailLabels: Record<MailKind, string> = {
  confirmation: "Bestellbestätigung",
  pickup: "Abholbenachrichtigung",
};
export const mailStatuses: Record<MailStatus, string> = {
  preview: "Vorschau – nicht versandt",
  queued: "Wartet auf Versand",
  processing: "Wird verarbeitet",
  handed: "An Versanddienst übergeben",
  failed: "Fehlgeschlagen",
  unknown: "Versandstatus unklar",
  held: "Zurückgehalten",
};
