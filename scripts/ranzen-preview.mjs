import { cp, mkdir, readFile, writeFile, symlink, lstat, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const isolated = path.join(root, ".ranzen-preview");
const runtime = path.join(isolated, "runtime");
export async function previewSettings() {
  await mkdir(isolated, { recursive: true });
  const original = parseEnv(await readFile(path.join(root, ".env.local"), "utf8"));
  if (!original.ADMIN_USER || !original.ADMIN_PASSWORD) throw new Error("Vorhandene Administrator-Anmeldung fehlt.");
  const settingsPath = path.join(isolated, "settings.json");
  let secret;
  try { secret = JSON.parse(await readFile(settingsPath, "utf8")).sessionSecret; } catch { /* new local session */ }
  if (!secret) { secret = randomBytes(48).toString("hex"); await writeFile(settingsPath, JSON.stringify({ sessionSecret: secret }), { mode: 0o600 }); }
  return { ADMIN_USER: original.ADMIN_USER, ADMIN_PASSWORD: original.ADMIN_PASSWORD, ADMIN_SESSION_SECRET: secret };
}
export async function safeEnvironment({ test = false, port = 4337, mailTest = false } = {}) {
  const credentials = await previewSettings();
  // Deliberately allowlist OS variables. Never inherit cloud, mail, billing or payment secrets.
  const os = {};
  for (const key of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "PATHEXT", "NUMBER_OF_PROCESSORS"])
    if (process.env[key]) os[key] = process.env[key];
  return { ...os, ...credentials, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
    RANZEN_LOCAL_PREVIEW: "1", RANZEN_APP_ORIGIN: "http://127.0.0.1:" + port, RANZEN_LOCAL_DB_PATH: path.join(isolated, mailTest ? "mail-e2e-db" : test ? "e2e-db" : "db"),
    RANZEN_MAIL_MODE: mailTest ? "test" : "preview",
    RANZEN_MAIL_CRON_SECRET: createHash("sha256").update("ranzen-mail:" + credentials.ADMIN_SESSION_SECRET).digest("hex"),
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:9", SUPABASE_URL: "http://127.0.0.1:9",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-preview-no-cloud", SUPABASE_SERVICE_ROLE_KEY: "local-preview-no-cloud",
    NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:" + port, SITE_URL: "http://127.0.0.1:" + port };
}
export async function prepare() {
  await mkdir(runtime, { recursive: true });
  for (const entry of ["app", "components", "lib", "public", "data", "supabase", "package.json", "package-lock.json", "next.config.ts", "middleware.ts", "vercel.json", "next-env.d.ts", "postcss.config.mjs", "tsconfig.json", "eslint.config.mjs"]) {
    const source = path.join(root, entry);
    try { await access(source); } catch { continue; }
    await cp(source, path.join(runtime, entry), { recursive: true, force: true, filter: async (from, to) => {
      if (/\.backup|\.bak$|\.env(?:\.|$)/i.test(path.basename(from))) return false;
      if ((await lstat(from)).isFile()) {
        try { if ((await readFile(from)).equals(await readFile(to))) return false; } catch { /* new file */ }
      }
      return true;
    } });
  }
  const modules = path.join(runtime, "node_modules");
  try { await lstat(modules); } catch { await symlink(path.join(root, "node_modules"), modules, "junction"); }
  // Never copy source .env files. The isolated runtime receives only this allowlist.
  const env = await safeEnvironment();
  const settings = Object.fromEntries(Object.entries(env).filter(([key]) => /^(ADMIN_|RANZEN_|NEXT_PUBLIC_|SUPABASE_|SITE_URL)/.test(key)));
  await writeFile(path.join(runtime, ".env.local"), Object.entries(settings).map(([key, value]) => key + "=" + JSON.stringify(value)).join("\n") + "\n", { mode: 0o600 });
  console.log("Isolierte Vorschau vorbereitet; ausschließlich lokale PostgreSQL-Datenbank, keine Cloud-/Mail-/Zahlungsschlüssel.");
}
function run(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), ...args], { cwd: runtime, env, stdio: "inherit", windowsHide: true });
    child.on("error", reject); child.on("exit", code => code === 0 ? resolve() : reject(new Error("Next.js beendet mit Code " + code)));
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2] || "start";
  const mailTest = process.argv.includes("--mail-test");
  const test = mailTest || process.argv.includes("--test");
  const port = test ? 4338 : 4337;
  if (mode === "prepare" || mode === "build") await prepare();
  if (mode === "build") await run(["build"], await safeEnvironment());
  else if (mode === "start") {
    console.log("Ranzen-Vorschau: http://127.0.0.1:" + port + "/ranzenmesse");
    await run(["start", "--hostname", "127.0.0.1", "--port", String(port)], await safeEnvironment({ test, port, mailTest }));
  } else if (mode !== "prepare") throw new Error("Erlaubt: prepare, build, start [--test | --mail-test]");
}
