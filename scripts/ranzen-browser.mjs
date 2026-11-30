import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const mode=process.argv[2]||"test";
if(!["test","install"].includes(mode))throw new Error("Erlaubt: test oder install");
const args=mode==="install"?["install","chromium","--only-shell"]:["test","--config=playwright.ranzen.config.mjs",...process.argv.slice(3)];
const child=spawn(process.execPath,[path.join(root,"node_modules/playwright/cli.js"),...args],{
  cwd:root,env:{...process.env,PLAYWRIGHT_BROWSERS_PATH:path.join(root,".ranzen-preview/browsers")},stdio:"inherit",windowsHide:true
});
child.on("error",error=>{console.error(error.message);process.exitCode=1;});
child.on("exit",code=>{process.exitCode=code||0;});
