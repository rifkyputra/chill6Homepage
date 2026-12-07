import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    environment: "node",
    // Each suite owns a real workerd process; bound memory on shared developer hosts.
    maxWorkers: 1,
    hookTimeout: 30000,
  },
});
