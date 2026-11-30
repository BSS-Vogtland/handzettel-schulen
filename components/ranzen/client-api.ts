export async function ranzenApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { ...init, cache: "no-store" });
  const body = await response.json();
  if (response.status === 401) {
    window.location.assign("/admin/login?next=" + encodeURIComponent(window.location.pathname));
    throw new Error("Sitzung beendet. Bitte erneut anmelden.");
  }
  if (!response.ok) throw new Error(body.error || body.message || "Anfrage fehlgeschlagen.");
  return body as T;
}
export const postJson = (body: unknown): RequestInit => ({
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
