import type { CountryModel } from "../model/country";

type Option = {
  id: string;
  label: string;
  crowdLabel: string;
};

const searchText = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const filterOptions = (options: Option[], query: string): Option[] => {
  const term = searchText(query.trim());
  return term ? options.filter(({ label }) => searchText(label).includes(term)) : options;
};

export type QuizStep = {
  id: string;
  attr: string;
  title: string;
  blurb?: string;
  resultLabel: string;
  questionIds: string[];
} & ({ kind: "dob" } | { kind: "single"; options: Option[] });

export type Quiz = {
  model: CountryModel;
  iso3: string;
  countryName: string;
  population: number;
  steps: QuizStep[];
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const daysInMonth = (year: number, month: number): number => new Date(year, month, 0).getDate();
const readNum = (text: string | undefined): number => (text && /^\d+$/.test(text) ? Number(text) : Number.NaN);

const readDob = (answers: Record<string, string>, today = new Date()) => {
  const year = readNum(answers.dob_year);
  const month = readNum(answers.dob_month);
  const day = readNum(answers.dob_day);
  if (!answers.dob_year && !answers.dob_month && !answers.dob_day) return "Enter a day, month or year.";
  if (answers.dob_year && !(year >= 1900 && year <= today.getFullYear())) {
    return `Enter a four-digit year between 1900 and ${today.getFullYear()}.`;
  }
  if (answers.dob_month && !(month >= 1 && month <= 12)) return "Enter a month from 1 to 12.";
  const lastDay = month ? daysInMonth(year || 2000, month) : 31;
  if (answers.dob_day && !(day >= 1 && day <= lastDay)) return "Enter a valid day for your date of birth.";
  let age = today.getFullYear() - year;
  if (new Date(today.getFullYear(), (month || 1) - 1, day || 1) > today) age--;
  if (age < 0) return "Your date of birth can’t be in the future.";
  if (age < 18) return "This quiz is for people aged 18 or older.";
  return { year, month, day, age };
};

export const dobError = (answers: Record<string, string>, today?: Date): string | null => {
  const dob = readDob(answers, today);
  return typeof dob === "string" ? dob : null;
};

const dayShare = (year: number, month: number, day: number): number => {
  if (!day) return 1;
  const inYear = (y: number) => {
    const inMonth = (m: number) => {
      const days = daysInMonth(y, m);
      return day <= days ? 1 / days : 0;
    };
    if (month) return inMonth(month);
    return MONTHS.reduce((sum, _, i) => sum + inMonth(i + 1), 0) / 12;
  };
  // The Gregorian calendar has 97 leap years every 400 years.
  return year ? inYear(year) : (97 * inYear(2000) + 303 * inYear(2001)) / 400;
};

const crowdLabel = (population: number, share: number) => {
  const people = share * population;
  if (people >= 1e6) return `${(people / 1e6).toFixed(1)}M`;
  if (people >= 1e3) return `${(people / 1e3).toFixed(0)}k`;
  if (people >= 1) return `${Math.round(people)}`;
  return `< 1`;
};

const QUESTION_TEXT: Record<string, { title: string; blurb?: string; resultLabel?: string }> = {
  "Home location": {
    title: "Where do you live?",
    blurb: "We used census regions, so choose the one closest to where you live.",
  },
  Sex: {
    title: "What’s your legal sex?",
    blurb:
      "We trained our model on census data that only records sex as male or female, so we use those two categories here.",
  },
  "Marital status": { title: "What’s your marital status?" },
  Religion: { title: "What’s your religion?" },
  "Race or ethnicity": { title: "How would you describe your race or ethnicity?" },
  Employment: {
    title: "Are you currently employed?",
    blurb: "Pick the category closest to your situation.",
  },
  Education: { title: "What’s your highest level of education?" },
  "Household size": {
    title: "How many people usually live in your house or flat?",
    blurb: "Include yourself and any children who live with you.",
    resultLabel: "People in your house",
  },
  "Urban/rural": { title: "Do you live in an urban or rural area?", resultLabel: "Type of area" },
  Cars: { title: "How many cars do the people in your house have?" },
  "Has a car": { title: "Does anyone in your house have a car?", resultLabel: "Cars" },
};

const AGE_ATTR = "Age";

const ageIndex = (model: CountryModel, age: number): number => {
  // Use the nearest available age for gaps and open-ended final groups.
  const ages = model.marginals[AGE_ATTR].uniqVals;
  return ages.reduce<number>(
    (closest, value, index) =>
      Math.abs(Number(value) - age) < Math.abs(Number(ages[closest]) - age) ? index : closest,
    0,
  );
};

const buildOptions = (attr: string, model: CountryModel, population: number): Option[] => {
  const marginal = model.marginals[attr];
  return marginal.uniqVals.flatMap((value, index) => {
    if (value === null) return []; // Outside this question's survey population
    return { id: String(index), label: String(value), crowdLabel: crowdLabel(population, marginal.probs[index]) };
  });
};

export const buildQuiz = (model: CountryModel, iso3: string): Quiz => {
  const countryName = model.name ?? iso3;
  const population = model.pop_num ?? 1;

  const steps = model.avail_var.map<QuizStep>((attr) => {
    if (attr === AGE_ATTR) {
      return {
        attr,
        id: "dob",
        title: "What’s your date of birth?",
        blurb:
          "Enter your full date of birth, or just a year or month. The more information, the more you can be identified from.",
        kind: "dob",
        questionIds: ["dob_day", "dob_month", "dob_year"],
        resultLabel: "Date of birth",
      };
    }

    const copy = QUESTION_TEXT[attr];
    const id = attr.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const options = buildOptions(attr, model, population);
    if (options.length === 0) throw new Error(`No answers for ${attr}`);
    return {
      id,
      attr,
      title: copy?.title ?? attr,
      blurb: copy?.blurb,
      kind: "single",
      questionIds: [id],
      resultLabel: copy?.resultLabel ?? attr,
      options,
    };
  });

  return { model, iso3, countryName, population, steps };
};

const answerLabel = (model: CountryModel, step: QuizStep, answers: Record<string, string>) => {
  if (step.kind === "single") {
    const value = model.marginals[step.attr].uniqVals[readNum(answers[step.id])];
    return value == null ? undefined : String(value);
  }

  const dob = readDob(answers);
  if (typeof dob === "string") return;
  const { day, month, year } = dob;
  const parts: string[] = [];
  if (day) {
    parts.push(answers.dob_month ? String(day) : `Day ${day}${answers.dob_year ? "," : ""}`);
  }
  if (month) parts.push(MONTHS[month - 1]);
  if (year) parts.push(String(year));
  return parts.join(" ");
};

// Each step makes one chip, result row and toggle, even when it has several fields.
export const answeredSteps = (quiz: Quiz, answers: Record<string, string>) =>
  quiz.steps.flatMap((step, stepIndex) => {
    const value = answerLabel(quiz.model, step, answers);
    return value ? [{ id: step.id, stepIndex, label: step.resultLabel, value }] : [];
  });

export const modelInputs = (quiz: Quiz, answers: Record<string, string>, enabled: Record<string, boolean> = {}) => {
  const scales = quiz.steps.map(() => 1);
  const indices = quiz.steps.map((step, i) => {
    if (enabled[step.id] === false) return Number.NaN;
    if (step.kind === "single") {
      const index = readNum(answers[step.id]);
      return quiz.model.marginals[step.attr].uniqVals[index] == null ? Number.NaN : index;
    }
    const dob = readDob(answers);
    if (typeof dob === "string") return Number.NaN;
    scales[i] = dayShare(dob.year, dob.month, dob.day) / (dob.month ? 12 : 1);
    return dob.year ? ageIndex(quiz.model, dob.age) : Number.NaN;
  });
  return { indices, scales };
};

export const crowdRemaining = (population: number, matchProb: number) =>
  Math.max(1, Math.round(population * matchProb));
