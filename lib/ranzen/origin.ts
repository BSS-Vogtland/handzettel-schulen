// Compare against the explicitly configured public origin when NextURL normalizes loopback hosts.
export function mutationOriginMatches(origin: string | null, requestOrigin: string, configuredOrigin?: string): boolean {
  if (!origin) return false;
  try { return origin === (configuredOrigin ? new URL(configuredOrigin).origin : requestOrigin); }
  catch { return false; }
}
