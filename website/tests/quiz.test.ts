import { describe, expect, test } from "bun:test";
import { answeredSteps, buildQuiz, dobError, modelInputs } from "../src/data/quiz";
import { GBR, loadModel } from "./fixtures/models";

const quiz = buildQuiz(GBR, "GBR");

describe("US quiz", () => {
  const us = buildQuiz(loadModel("USA"), "USA");

  test("one race or ethnicity choice uses the weighted count for that group", () => {
    const step = us.steps.find(({ id }) => id === "race_or_ethnicity");
    if (step?.kind !== "single") throw new Error("Missing race or ethnicity choices");
    expect(us.steps.filter(({ title }) => /race|ethnicity|hispanic/i.test(title))).toHaveLength(1);
    expect(step.title).toBe("How would you describe your race or ethnicity?");
    const column = us.model.avail_var.indexOf(step.attr);
    const counts = step.options.map(({ id, label }) => {
      const index = modelInputs(us, { [step.id]: id }).indices[column];
      return [label, Math.round(253296531 * us.model.marginals[step.attr].probs[index])];
    });
    // Independent PERWT totals for adults from the 2016–2020 ACS.
    expect(counts).toEqual([
      ["Hispanic or Latino", 40890988],
      ["White", 159695016],
      ["Black or African American", 30276958],
      ["Asian", 14483053],
      ["Multiracial", 5292523],
      ["American Indian or Alaska Native", 1546421],
      ["Native Hawaiian or Pacific Islander", 399371],
      ["Other", 712201],
    ]);
  });

  test("unavailable employment responses are hidden", () => {
    const employment = us.steps.find(({ id }) => id === "employment");
    if (employment?.kind !== "single") throw new Error("Missing employment choices");
    expect(employment.options.map(({ label }) => label)).toEqual(["Employed", "Unemployed", "Not in the labour force"]);
  });
});

test("area, cars and house size stay in the quiz for every region", () => {
  const data = buildQuiz(loadModel("BEN"), "BEN");
  const [area, cars, size] = data.steps.slice(-3);
  expect(area.attr).toBe("Urban/rural");
  expect(cars.title).toBe("Does anyone in your house have a car?");
  expect(cars.resultLabel).toBe("Cars");
  expect(quiz.steps.find((step) => step.attr === "Cars")?.title).toBe(
    "How many cars do the people in your house have?",
  );
  expect(size.resultLabel).toBe("People in your house");
  const answers = { home_location: "0", urban_rural: "1" };
  expect(answeredSteps(data, answers)).toHaveLength(2);
  expect(modelInputs(data, answers).indices[data.model.avail_var.indexOf(area.attr)]).toBe(1);
});

test("employment keeps its original index after hiding an inapplicable answer", () => {
  const step = quiz.steps.find(({ id }) => id === "employment");
  if (step?.kind !== "single") throw new Error("Missing employment choices");
  expect(step.options[0]).toMatchObject({ id: "1", label: "Employed" });
  const answers = { dob_year: "1940", employment: step.options[0].id };
  const column = GBR.avail_var.indexOf("Employment");
  expect(modelInputs(quiz, answers).indices[column]).toBe(1);
  expect(modelInputs(quiz, { employment: "0" }).indices[column]).toBeNaN();
});

test("single choices use the display label and the original model index", () => {
  const race = GBR.avail_var.indexOf("Race or ethnicity");
  const index = GBR.marginals["Race or ethnicity"].uniqVals.indexOf("Indian");
  const answers = { race_or_ethnicity: String(index) };
  expect(answeredSteps(quiz, answers)[0]).toMatchObject({
    id: "race_or_ethnicity",
    label: "Race or ethnicity",
    value: "Indian",
  });
  expect(modelInputs(quiz, answers).indices[race]).toBe(index);
  expect(modelInputs(quiz, answers, { race_or_ethnicity: false }).indices[race]).toBeNaN();
});

test("birth details follow the form order", () => {
  const order = ["dob_day", "dob_month", "dob_year"];
  expect(quiz.steps.find((step) => step.kind === "dob")?.questionIds).toEqual(order);
  expect(answeredSteps(quiz, { dob_day: "1", dob_month: "2", dob_year: "2000" })[0].value).toBe("1 Feb 2000");
});

describe("date of birth as one answer", () => {
  const age = quiz.model.avail_var.indexOf("Age");
  const full = { dob_day: "05", dob_month: "01", dob_year: "1987" };

  test("accepts partial dates that could describe an adult and checks the eighteenth birthday", () => {
    const today = new Date(2026, 5, 15);
    const birthday = { dob_day: "15", dob_month: "6", dob_year: "2008" };
    expect(dobError(birthday, today)).toBeNull();
    expect(dobError({ ...birthday, dob_day: "16" }, today)).toMatch(/18 or older/);
    expect(dobError({ dob_year: "2008" }, today)).toBeNull();
    expect(dobError({ dob_year: "2009" }, today)).toMatch(/18 or older/);
  });

  test("one row combines the supplied date fields and scales age by month and day", () => {
    const rows = answeredSteps(quiz, full);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "dob", label: "Date of birth", value: "5 Jan 1987" });
    const monthAndDay = { dob_month: full.dob_month, dob_day: full.dob_day };
    expect(modelInputs(quiz, monthAndDay).scales[age]).toBeCloseTo(1 / 12 / 31, 10);
    expect(answeredSteps(quiz, {})).toEqual([]);
  });

  test("partial dates don't imply missing fields", () => {
    expect(answeredSteps(quiz, { dob_day: "5" })[0].value).toBe("Day 5");
    expect(answeredSteps(quiz, { dob_month: "2", dob_day: "29" })[0].value).toBe("29 Feb");
    expect(answeredSteps(quiz, { dob_year: "1987" })[0].value).toBe("1987");
  });

  test("disabling the date removes both age and date precision from the model", () => {
    const answers = { ...full, sex: "1" };
    expect(modelInputs(quiz, answers, { dob: false })).toEqual(modelInputs(quiz, { sex: "1" }));
    const { indices, scales } = modelInputs(quiz, answers);
    expect(indices[age]).toBeGreaterThanOrEqual(0);
    expect(scales[age]).toBeLessThan(1 / 12);
    expect(modelInputs(quiz, { dob_month: "1" }, { dob: false }).scales[age]).toBe(1);
  });
});

const shareForAge = (iso3: string, age: number): number => {
  const countryQuiz = buildQuiz(loadModel(iso3), iso3);
  const answers = { dob_year: String(new Date().getFullYear() - age) };
  const i = countryQuiz.model.avail_var.indexOf("Age");
  const { indices, scales } = modelInputs(countryQuiz, answers);
  return countryQuiz.model.marginals.Age.probs[indices[i]] * scales[i];
};

describe("birth year shares", () => {
  test("UK ages use the exported yearly shares and keep the open-ended group", () => {
    expect(shareForAge("GBR", 30)).toBeCloseTo(0.2894218932265164 / 15, 12);
    expect(shareForAge("GBR", 44)).toBe(shareForAge("GBR", 30));
    expect(shareForAge("GBR", 105)).toBe(shareForAge("GBR", 95));
  });

  test("a country listing every year keeps that year's own share", () => {
    const age = loadModel("FRA").marginals.Age;
    expect(shareForAge("FRA", 40)).toBe(age.probs[age.uniqVals.indexOf(40)]);
  });
});
