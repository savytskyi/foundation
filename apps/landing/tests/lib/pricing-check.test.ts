import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const catalog = JSON.parse(readFileSync(new URL("../../../api/src/scripts/demo-catalog.json", import.meta.url), "utf8"));

describe("release pricing check", () => {
  it("requires a release snapshot in production and allows the demo in development", () => {
    const env = { ...process.env, LANDING_CATALOG_FILE: "", NODE_ENV: "development", VERCEL_ENV: "" };
    const production = spawnSync(process.execPath, ["scripts/check-pricing.mjs", "--production"], { env, encoding: "utf8" });
    expect(production.status).toBe(1);
    expect(production.stderr).toContain("Set LANDING_CATALOG_FILE");
    const development = spawnSync(process.execPath, ["scripts/check-pricing.mjs"], { env, encoding: "utf8" });
    expect(development.status).toBe(0);
  });

  it.each([
    { id: "unpublished" },
    { priceCents: 100 },
    { currency: "CAD" },
    { interval: "YEAR" },
  ])("rejects a fixed offer when the intended catalog changes %j", (change) => {
    const directory = mkdtempSync(join(tmpdir(), "landing-catalog-"));
    try {
      const file = join(directory, "catalog.json");
      writeFileSync(file, JSON.stringify({
        ...catalog,
        plans: [{ ...catalog.plans[0], ...change }, ...catalog.plans.slice(1)],
      }));
      const result = spawnSync(process.execPath, ["scripts/check-pricing.mjs"], {
        encoding: "utf8",
        env: { ...process.env, LANDING_CATALOG_FILE: file },
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Monthly: fixed price and offering ID must match");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
