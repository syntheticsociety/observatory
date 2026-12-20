import { probOfMatch } from "../model/copula";
import createMvndst from "../model/generated/mvndst.mjs";
import wasmUrl from "../model/generated/mvndst.wasm?url&inline";
import GBR from "./country_models/GBR.json";
import { DRAWS, SEED } from "./estimates";
import { answerIndices, buildQuiz, crowdRemaining, shareScales } from "./quiz";

// Astro evaluates the portraits at build time. The homepage only needs the finished text and counts.
const wasm = await createMvndst({ locateFile: () => wasmUrl });
const quiz = buildQuiz(GBR, "GBR");
export const population = GBR.pop_num ?? 67_330_000;

const PLACE_NAME: Record<string, string> = {
  "North East": "the North East",
  "North West": "the North West",
  "Yorkshire and the Humber": "Yorkshire",
  "East Midlands": "the East Midlands",
  "West Midlands": "the West Midlands",
  "East of England": "the East of England",
  "South East": "the South East",
  "South West": "the South West",
  "Outer London, Inner London": "London",
};

const MARITAL_WORD = {
  "Single/never married": "single",
  "Married/in union": "married",
  "Separated/divorced/spouse absent": "divorced",
  Widowed: "widowed",
};

type Details = {
  marital?: keyof typeof MARITAL_WORD;
  race?: "Indian" | "Pakistani" | "Black African" | "Chinese";
  employment?: "Employed" | "Unemployed";
};

function portraitCount(bornYear: number, values: Record<string, string | undefined>) {
  const answers: Record<string, string> = { dob_year: String(bornYear) };
  for (const step of quiz.steps) {
    const value = values[step.id];
    if (step.kind !== "single" || !value) continue;
    const option = step.options.find(({ label }) => label === value);
    if (!option) throw new Error(`Unknown portrait value for ${step.attr}: ${value}`);
    answers[step.id] = option.id;
  }
  const matchProb = probOfMatch(wasm, GBR, answerIndices(quiz, answers, {}), {
    scales: shareScales(quiz, answers, {}),
    draws: DRAWS,
    seed: SEED,
  });
  return crowdRemaining(population, matchProb);
}

function portrait(
  sex: "Male" | "Female",
  bornYear: number,
  location: string,
  { marital, race, employment }: Details = {},
) {
  const noun = sex === "Male" ? "man" : "woman";
  const head = [marital && MARITAL_WORD[marital], race, noun].filter(Boolean).join(" ");
  const article = /^[aeiou]/i.test(head) ? "An" : "A";
  const work = employment === "Unemployed" ? ", out of work" : employment ? ", in work" : "";
  const place = PLACE_NAME[location] ?? location;
  return {
    sentence: `${article} ${head}, born in ${bornYear}, living in ${place}${work},`,
    crowd: portraitCount(bornYear, { sex, marital_status: marital, home_location: location, race, employment }),
  };
}

export const portraits = [
  portrait("Male", 1974, "South East", { marital: "Married/in union", employment: "Employed" }),
  portrait("Female", 1999, "Outer London, Inner London", { marital: "Single/never married" }),
  portrait("Female", 1990, "Scotland", { marital: "Married/in union" }),
  portrait("Male", 2004, "North West", { employment: "Employed" }),
  portrait("Female", 1955, "Wales", { marital: "Widowed" }),
  portrait("Male", 1989, "West Midlands", { race: "Pakistani", marital: "Married/in union" }),
  portrait("Female", 1995, "Outer London, Inner London", { race: "Black African", employment: "Employed" }),
  portrait("Male", 1999, "Yorkshire and the Humber", { marital: "Single/never married", employment: "Unemployed" }),
  portrait("Female", 1970, "East of England", { marital: "Separated/divorced/spouse absent", employment: "Employed" }),
  portrait("Male", 1960, "South West", { marital: "Married/in union" }),
  portrait("Female", 1985, "East Midlands", { race: "Indian", marital: "Married/in union", employment: "Employed" }),
  portrait("Male", 2008, "Northern Ireland"),
  portrait("Female", 2004, "North East", { marital: "Single/never married", employment: "Employed" }),
  portrait("Male", 1994, "Outer London, Inner London", { race: "Chinese", employment: "Employed" }),
  portrait("Female", 1974, "North West", { marital: "Married/in union", employment: "Employed" }),
  portrait("Male", 1999, "Wales", { marital: "Single/never married" }),
  portrait("Female", 1959, "South East", { marital: "Widowed", employment: "Unemployed" }),
  portrait("Male", 1989, "East of England", { marital: "Married/in union", employment: "Employed" }),
  portrait("Female", 1995, "Scotland", { marital: "Single/never married", employment: "Employed" }),
  portrait("Male", 1970, "Yorkshire and the Humber", { marital: "Separated/divorced/spouse absent" }),
];
