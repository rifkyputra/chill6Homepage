import { bindings, defineConfig, triggers } from "cf/config";
export default defineConfig(({ mode }) => {
  const production = mode === "production";
  const suffix = production ? "" : "-staging";
  const host = `journal-api${suffix}.chill6.space`;
  return {
    worker: {
      name: `chill6-journal-api${suffix}`,
      compatibilityDate: "2026-07-01",
      compatibilityFlags: ["nodejs_compat"],
      entrypoint: "src/index.ts",
      domains: [host],
      workersDev: false,
      observability: {
        enabled: true,
        redactQueryString: true,
        logs: { enabled: true, invocationLogs: false },
        traces: { enabled: false },
      },
      triggers: [triggers.scheduled({ schedule: "23 * * * *" })],
      env: {
        DB: bindings.d1({ name: `chill6-journal${suffix}` }),
        MEDIA: bindings.r2({ name: `chill6-journal-private${suffix}` }),
        BETTER_AUTH_URL: bindings.text(`https://${host}`),
        ALLOWED_ORIGIN: bindings.text("https://chill6.space"),
        BETTER_AUTH_SECRET: bindings.secret(),
      },
    },
  };
});
