import { bindings, defineConfig, exports as workerExports, triggers } from "cf/config";
export default defineConfig(({ mode }) => {
  const production = mode === "production";
  const suffix = production ? "" : "-staging";
  const host = `journal-api${suffix}.chill6.space`;
  const name = `chill6-journal-api${suffix}`;
  return {
    worker: {
      name,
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
      triggers: [
        triggers.scheduled({ schedule: "23 * * * *" }),
        // Serialize consumers so a queued retry observes the previous device claims.
        triggers.queue({ name: `moment-push${suffix}`, maxConcurrency: 1 }),
      ],
      // One Lounge room per island owner, SQLite-backed storage for persisted object state.
      exports: { IslandRoom: workerExports.durableObject({ storage: "sqlite" }) },
      env: {
        DB: bindings.d1({ name: `chill6-journal${suffix}` }),
        MEDIA: bindings.r2({ name: `chill6-journal-private${suffix}` }),
        ISLAND_ROOM: bindings.durableObject({ worker: name, exportName: "IslandRoom" }),
        MOMENT_PUSH: bindings.queue({ name: `moment-push${suffix}` }),
        BETTER_AUTH_URL: bindings.text(`https://${host}`),
        ALLOWED_ORIGIN: bindings.text("https://chill6.space"),
        BETTER_AUTH_SECRET: bindings.secret(),
        VAPID_PUBLIC_KEY: bindings.secret(),
        VAPID_PRIVATE_KEY: bindings.secret(),
        VAPID_SUBJECT: bindings.secret(),
      },
    },
  };
});
