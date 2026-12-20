import { describe, expect, test } from "bun:test";
import { countries as picker } from "../src/data/country_models/countries.json";
import { countries } from "../src/data/country_models/manifest.json";
import { buildQuiz } from "../src/data/quiz";
import { GBR, loadModel } from "./fixtures/models";

const commonest = (attr: string) => {
  const { probs, uniqVals } = GBR.marginals[attr];
  return uniqVals[probs.indexOf(Math.max(...probs))];
};

describe("shipped country models", () => {
  test("model dimensions and picker entries match the manifest", () => {
    expect(picker).toHaveLength(countries.length);
    for (const [i, { iso3, name, avail_var, n_attrs, pop_num }] of countries.entries()) {
      const model = loadModel(iso3);
      const quiz = buildQuiz(model, iso3);
      expect(
        quiz.steps.map((step) => step.attr),
        iso3,
      ).toEqual(avail_var);
      expect(picker[i], iso3).toEqual({ iso3, name, pop_num, n_attrs });
      expect(quiz.population, iso3).toBe(pop_num);
      expect(quiz.steps, iso3).toHaveLength(n_attrs);
      expect(model.avail_var, iso3).toEqual(avail_var);
      expect(Object.keys(model.marginals), iso3).toEqual(avail_var);
      expect(model.corr, iso3).toHaveLength(n_attrs);
      for (const row of model.corr) expect(row, iso3).toHaveLength(avail_var.length);
    }
  });

  test("locations have distinct, non-empty labels", () => {
    for (const { iso3 } of countries) {
      const regions = loadModel(iso3).marginals["Home location"];
      if (!regions) continue;
      const labels = regions.uniqVals.map((value) => String(value).trim());
      expect(labels, iso3).not.toContain("");
      expect(labels, iso3).not.toContain("Unknown");
      expect(new Set(labels).size, iso3).toBe(labels.length);
    }
  });

  // Shares attached to the wrong answers still sum to one, so only known facts about the country catch them.
  test("GBR shares sit on the answers they belong to", () => {
    expect(commonest("Religion")).toBe("Christian");
    expect(commonest("Race or ethnicity")).toBe("White");
  });
});
