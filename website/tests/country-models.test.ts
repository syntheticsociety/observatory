import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { countries } from "../src/data/country_models/manifest.json";
import type { CountryModel } from "../src/model/copula";

const load = (iso3: string): CountryModel =>
  JSON.parse(readFileSync(resolve(import.meta.dir, `../src/data/country_models/${iso3}.json`), "utf8"));
const GBR = load("GBR");

const commonest = (attr: string): string | number => {
  const { probs, uniqVals } = GBR.marginals[attr];
  return uniqVals[probs.indexOf(Math.max(...probs))];
};

describe("shipped country models", () => {
  test("model dimensions match manifest", () => {
    for (const { iso3, avail_var, n_attrs } of countries) {
      const model = load(iso3);
      expect(model.avail_var, iso3).toEqual(avail_var);
      expect(Object.keys(model.marginals), iso3).toEqual(avail_var);
      expect(model.corr, iso3).toHaveLength(n_attrs);
      for (const row of model.corr) expect(row, iso3).toHaveLength(avail_var.length);
    }
  });

  test("locations have distinct, non-empty labels", () => {
    for (const { iso3 } of countries) {
      const regions = load(iso3).marginals["Home location"];
      if (!regions) continue;
      const labels = regions.uniqVals.map((value) => String(value).trim());
      expect(labels, iso3).not.toContain("");
      expect(new Set(labels).size, iso3).toBe(labels.length);
    }
  });

  // Shares attached to the wrong answers still sum to one, so only known facts about the country catch them.
  test("GBR shares sit on the answers they belong to", () => {
    expect(commonest("Religion")).toBe("Christian");
    expect(commonest("Race")).toBe("White");
    expect(commonest("Age")).toBe(37); // Midpoint of 30–44, the widest UK age band
  });
});
