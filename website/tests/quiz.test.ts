import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { answeredSteps, answerIndices, buildQuiz, computeShare, crowdRemaining, shareScales } from "../src/data/quiz";
import type { CountryModel } from "../src/model/copula";

const root = resolve(import.meta.dir, "..");
const load = (iso3: string): CountryModel =>
  JSON.parse(readFileSync(resolve(root, `src/data/country_models/${iso3}.json`), "utf8"));

test("birth details follow the form order", () => {
  const quiz = buildQuiz(load("GBR"), "GBR");
  const order = ["dob_day", "dob_month", "dob_year"];
  expect(quiz.steps.find((step) => step.kind === "dob")?.questionIds).toEqual(order);
  expect(quiz.questions.filter((question) => question.kind !== "single").map(({ id }) => id)).toEqual(order);
});

describe("date of birth as one answer", () => {
  const quiz = buildQuiz(load("GBR"), "GBR");
  const age = quiz.model.avail_var.indexOf("Age");
  const full = { dob_day: "05", dob_month: "01", dob_year: "1987" };

  test("one row combines the shares of all supplied fields", () => {
    const rows = answeredSteps(quiz, full);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "dob", label: "Date of birth", value: "5 Jan 1987" });
    expect(Math.round(quiz.population * rows[0].share)).toBe(crowdRemaining(quiz, full));
    expect(answeredSteps(quiz, {})).toEqual([]);
  });

  test("partial dates don't imply missing fields", () => {
    expect(answeredSteps(quiz, { dob_day: "5" })[0].value).toBe("Day 5");
    expect(answeredSteps(quiz, { dob_month: "2", dob_day: "29" })[0].value).toBe("29 Feb");
    expect(answeredSteps(quiz, { dob_year: "1987" })[0].value).toBe("1987");
  });

  test("disabling the date removes both age and date precision from the model", () => {
    const answers = { ...full, sex: "female" };
    const noDate = { sex: "female" };
    expect(answerIndices(quiz, answers, { dob: false })).toEqual(answerIndices(quiz, noDate, {}));
    expect(shareScales(quiz, answers, { dob: false })).toEqual(shareScales(quiz, noDate, {}));
    expect(answerIndices(quiz, answers, { dob: true })[age]).toBeGreaterThanOrEqual(0);
    expect(shareScales(quiz, answers, { dob: true })[age]).toBeLessThan(1 / 12);
    expect(shareScales(quiz, { dob_month: "1" }, { dob: false })[age]).toBe(1);
  });
});

const shareForAge = (iso3: string, age: number): number => {
  const quiz = buildQuiz(load(iso3), iso3);
  const question = quiz.questions.find((candidate) => candidate.kind === "dob_year");
  if (!question) throw new Error(`${iso3} has no birth year question`);
  return computeShare(quiz, question, { dob_year: String(new Date().getFullYear() - age) });
};

describe("birth year shares", () => {
  // The UK stores age in bands, so the years inside one split its share instead of each claiming all of it.
  test("GBR birth years add up to the bands they cover", () => {
    let total = 0;
    for (let age = 20; age <= 69; age++) total += shareForAge("GBR", age);
    const covered = load("GBR").marginals.Age.probs.slice(1, 7); // Bands 22…67, which span ages 20–69
    expect(total).toBeCloseTo(
      covered.reduce((a, b) => a + b, 0),
      1,
    );
  });

  test("a country listing every year keeps that year's own share", () => {
    const age = load("FRA").marginals.Age;
    expect(shareForAge("FRA", 40)).toBe(age.probs[age.uniqVals.indexOf(40)]);
  });
});
