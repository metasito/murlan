// PROTOTYPE: records and measures each `?look=` against a production export already served at LOOK_URL.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: /lookProto\.spec\.ts$/,
  timeout: 300_000,
  workers: 1,
  reporter: "line",
  use: {
    baseURL: process.env.LOOK_URL ?? "http://localhost:5077",
    reducedMotion: "no-preference",
    launchOptions: { args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] },
  },
});
