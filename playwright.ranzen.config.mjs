import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/ranzen/browser", fullyParallel: false, workers: 1, timeout: 180000,
  globalTimeout: 600000, expect: { timeout: 15000 }, retries: 0, reporter: [["list"]],
  outputDir: "./tmp/ranzen-e2e-results",
  use: { baseURL: "http://127.0.0.1:4338", browserName: "chromium", actionTimeout: 15000, navigationTimeout: 20000, headless: true, hasTouch: true, launchOptions: { chromiumSandbox: true }, viewport: { width:1280,height:800 }, screenshot:"only-on-failure", trace:"off" }
});