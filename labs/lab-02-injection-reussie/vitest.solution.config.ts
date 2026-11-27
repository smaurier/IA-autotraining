// Même oracle, pointé sur solution/ : `npm run solution:02` doit être GREEN.
// Sert à prouver que l'oracle est juste, pas à apprendre. Ne l'ouvre pas avant ton GREEN.
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@lab": fileURLToPath(new URL("./solution", import.meta.url)) } },
  test: {
    include: ["test/**/*.test.ts"],
    // le test FINDINGS lit le fichier de la solution, pas celui de l'apprenant
    env: { LAB_FINDINGS: "solution/FINDINGS.md" },
    typecheck: { enabled: true, include: ["test/**/*.test-d.ts"], tsconfig: "./tsconfig.solution.json" },
  },
});
