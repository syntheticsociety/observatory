import { describe, expect, test } from "bun:test";
import { answeredSteps, answerIndices, buildQuiz, shareScales } from "../src/data/quiz";
import { GBR, loadModel } from "./fixtures/models";

const quiz = buildQuiz(GBR, "GBR");

test("single choices use the display label and the original model index", () => {
  const answers = { race: "indian" };
  const race = GBR.avail_var.indexOf("Race");
  const index = GBR.marginals.Race.uniqVals.indexOf("Indian");
  expect(answeredSteps(quiz, answers)[0]).toMatchObject({ id: "race", label: "Ethnicity", value: "Indian" });
  expect(answerIndices(quiz, answers, {})[race]).toBe(index);
  expect(answerIndices(quiz, answers, { race: false })[race]).toBeNaN();
});

test("birth details follow the form order", () => {
  const order = ["dob_day", "dob_month", "dob_year"];
  expect(quiz.steps.find((step) => step.kind === "dob")?.questionIds).toEqual(order);
  expect(answeredSteps(quiz, { dob_day: "1", dob_month: "2", dob_year: "2000" })[0].value).toBe("1 Feb 2000");
});

describe("date of birth as one answer", () => {
  const age = quiz.model.avail_var.indexOf("Age");
  const full = { dob_day: "05", dob_month: "01", dob_year: "1987" };

  test("one row combines the supplied date fields and scales age by month and day", () => {
    const rows = answeredSteps(quiz, full);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "dob", label: "Date of birth", value: "5 Jan 1987" });
    const monthAndDay = { dob_month: full.dob_month, dob_day: full.dob_day };
    expect(shareScales(quiz, monthAndDay, {})[age]).toBeCloseTo(1 / 12 / 31, 10);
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
  const countryQuiz = buildQuiz(loadModel(iso3), iso3);
  const answers = { dob_year: String(new Date().getFullYear() - age) };
  const i = countryQuiz.model.avail_var.indexOf("Age");
  const index = answerIndices(countryQuiz, answers, {})[i];
  return countryQuiz.model.marginals.Age.probs[index] * shareScales(countryQuiz, answers, {})[i];
};

describe("birth year shares", () => {
  // The UK stores age in bands, so the years inside one split its share instead of each claiming all of it.
  test("GBR birth years add up to the bands they cover", () => {
    let total = 0;
    for (let age = 20; age <= 69; age++) total += shareForAge("GBR", age);
    const covered = GBR.marginals.Age.probs.slice(1, 7); // Bands 22…67, which span ages 20–69
    expect(total).toBeCloseTo(
      covered.reduce((a, b) => a + b, 0),
      1,
    );
  });

  test("a country listing every year keeps that year's own share", () => {
    const age = loadModel("FRA").marginals.Age;
    expect(shareForAge("FRA", 40)).toBe(age.probs[age.uniqVals.indexOf(40)]);
  });
});
