import type { CountryModel } from "../model/copula";

export type Option = {
  id: string;
  label: string;
  crowdLabel: string; // How many people share this answer, as text: "2.4M", "310k".
  index: number;
  share: number;
};

const searchText = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const filterOptions = (options: Option[], query: string): Option[] => {
  const term = searchText(query.trim());
  return term
    ? options.filter(({ label }) => searchText(label).includes(term))
    : options;
};

export type Question = {
  id: string;
  attr: string;
  kind: "single" | "dob_year" | "dob_month" | "dob_day";
  title: string;
  blurb?: string;
  options: Option[];
};

export type QuizStep = {
  id: string;
  title: string;
  blurb?: string;
  kind: "single" | "dob";
  questionIds: string[];
};

export type Quiz = {
  model: CountryModel;
  iso3: string;
  countryName: string;
  population: number;
  questions: Question[];
  steps: QuizStep[];
  resultLabels: Record<string, string>;
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const validYear = (
  year: number,
  currentYear = new Date().getFullYear(),
): boolean => Number.isInteger(year) && year >= 1900 && year <= currentYear;
const validMonth = (month: number): boolean =>
  Number.isInteger(month) && month >= 1 && month <= 12;
const daysInMonth = (year: number, month: number): number =>
  new Date(year, month, 0).getDate();
const validDay = (
  day: number,
  month = Number.NaN,
  year = Number.NaN,
): boolean => {
  if (!Number.isInteger(day) || day < 1 || day > 31) return false;
  // Without a year, 29 February is possible.
  return (
    !validMonth(month) ||
    day <= daysInMonth(validYear(year) ? year : 2000, month)
  );
};

const readNum = (text: string | undefined): number =>
  text && /^\d+$/.test(text) ? Number(text) : Number.NaN;

const readDob = (answers: Record<string, string>) => ({
  year: readNum(answers.dob_year),
  month: readNum(answers.dob_month),
  day: readNum(answers.dob_day),
});

type BirthDate = ReturnType<typeof readDob>;

const ageToday = ({ year, month, day }: BirthDate): number => {
  const now = new Date();
  let age = now.getFullYear() - year;
  const monthsToBirthday = now.getMonth() + 1 - month;
  if (
    validMonth(month) &&
    (monthsToBirthday < 0 || (monthsToBirthday === 0 && now.getDate() < day))
  )
    age--;
  return Math.max(0, Math.min(100, age));
};

export const dobError = (
  answers: Record<string, string>,
  today = new Date(),
): string | null => {
  const { year, month, day } = readDob(answers);
  if (!answers.dob_year && !answers.dob_month && !answers.dob_day)
    return "Enter a day, month or year.";
  if (answers.dob_year && !validYear(year, today.getFullYear())) {
    return `Enter a four-digit year between 1900 and ${today.getFullYear()}.`;
  }
  if (answers.dob_month && !validMonth(month))
    return "Enter a month from 1 to 12.";
  if (answers.dob_day && !validDay(day, month, year))
    return "Enter a valid day for your date of birth.";
  // A partial date is possible if its earliest matching date has already passed.
  if (
    year === today.getFullYear() &&
    new Date(year, (month || 1) - 1, day || 1) > today
  ) {
    return "Your date of birth can’t be in the future.";
  }
  return null;
};

export const isValidDob = (answers: Record<string, string>): boolean =>
  dobError(answers) === null;

const dayShare = ({ year, month, day }: BirthDate): number => {
  if (!validDay(day, month, year)) return 1;
  const inYear = (y: number) => {
    const inMonth = (m: number) => {
      const days = daysInMonth(y, m);
      return day <= days ? 1 / days : 0;
    };
    if (validMonth(month)) return inMonth(month);
    return MONTHS.reduce((sum, _, i) => sum + inMonth(i + 1), 0) / 12;
  };
  // The Gregorian calendar has 97 leap years every 400 years.
  return validYear(year)
    ? inYear(year)
    : (97 * inYear(2000) + 303 * inYear(2001)) / 400;
};

const crowdLabel = (population: number, share: number) => {
  const people = share * population;
  if (people >= 1e6) return `${(people / 1e6).toFixed(1)}M`;
  if (people >= 1e3) return `${(people / 1e3).toFixed(0)}k`;
  if (people >= 1) return `${Math.round(people)}`;
  return `< 1`;
};

const slugify = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "x";

const QUESTION_TEXT: Record<
  string,
  { title: string; blurb?: string; resultLabel: string }
> = {
  "Home location": {
    title: "Where do you live?",
    blurb:
      "We used census regions, so choose the one closest to where you live.",
    resultLabel: "Home location",
  },
  Sex: {
    title: "What’s your legal sex?",
    blurb: "We trained our model on census data that only records sex as male or female, so we use those two categories here.",
    resultLabel: "Sex",
  },
  "Marital status": {
    title: "What’s your marital status?",
    resultLabel: "Marital status",
  },
  Religion: { title: "What’s your religion?", resultLabel: "Religion" },
  Race: {
    title: "How would you describe your ethnicity?",
    resultLabel: "Ethnicity",
  },
  Employment: {
    title: "Are you currently employed?",
    blurb: "Pick the category closest to your situation.",
    resultLabel: "Employment",
  },
  "Children": {
    title: "How many children do you have?",
    resultLabel: "Children",
  },
  Education: {
    title: "What’s your highest level of education?",
    resultLabel: "Education",
  },
};

const AGE_ATTR = "Age";

const SKIPPED_ATTRS = new Set(["Urban/rural"]); // In the models but never asked about for now

// Each country's model stores its own set of ages rather than every year from 0
// to 100: the UK has [17,22,27,…], others list every year in a range. Find the
// closest age the model knows about and return where it sits in that list, which
// is what both the share lookup and the model expect.
const ageIndex = (model: CountryModel, age: number): number => {
  const ages = model.marginals[AGE_ATTR]?.uniqVals;
  if (!ages || ages.length === 0) return Number.NaN;
  return ages.reduce<number>(
    (closest, value, index) =>
      Math.abs(Number(value) - age) < Math.abs(Number(ages[closest]) - age)
        ? index
        : closest,
    0,
  );
};

// How many birth years one age entry stands for: a band midpoint covers half the
// gap to each neighbour, an every-year listing gives 1.
const ageSpanYears = (model: CountryModel, age: number): number => {
  const ages = model.marginals[AGE_ATTR]?.uniqVals;
  const index = ageIndex(model, age);
  if (!ages || ages.length < 2 || Number.isNaN(index)) return 1;
  const lo = Math.max(index - 1, 0);
  const hi = Math.min(index + 1, ages.length - 1);
  return (Number(ages[hi]) - Number(ages[lo])) / (hi - lo);
};

/** Share of the country born in one particular year, for someone of this age. */
export const ageShare = (model: CountryModel, age: number): number =>
  (model.marginals[AGE_ATTR]?.probs[ageIndex(model, age)] ?? 1) /
  ageSpanYears(model, age);

const buildOptions = (
  attr: string,
  model: CountryModel,
  population: number,
): Option[] => {
  const marginal = model.marginals[attr];
  if (!marginal) return [];
  return marginal.uniqVals.map((value, i) => ({
    id: slugify(String(value)) || `i${i}`,
    label: String(value),
    crowdLabel: crowdLabel(population, marginal.probs[i] ?? 0),
    index: i,
    share: marginal.probs[i] ?? 0,
  }));
};

const dedupeOptionIds = (options: Option[]): Option[] => {
  const seen = new Map<string, number>();
  return options.map((option) => {
    const count = (seen.get(option.id) ?? 0) + 1;
    seen.set(option.id, count);
    return count === 1 ? option : { ...option, id: `${option.id}_${count}` };
  });
};

export const buildQuiz = (model: CountryModel, iso3: string): Quiz => {
  const countryName = model.name ?? iso3;
  const population = model.pop_num ?? 1;

  const questions: Question[] = [];
  const steps: QuizStep[] = [];
  const resultLabels: Record<string, string> = {};

  // We use the same order of attributes throughout
  for (const attr of model.avail_var) {
    if (SKIPPED_ATTRS.has(attr)) continue;
    if (attr === AGE_ATTR) {
      const fields = [
        ["dob_day", "Birth day", "Birth day"],
        ["dob_month", "Birth month", "Birth month"],
        ["dob_year", "Age", "Birth year"],
      ] as const;
      questions.push(
        ...fields.map(([id, fieldAttr, title]) => ({
          id,
          attr: fieldAttr,
          kind: id,
          title,
          options: [],
        })),
      );
      steps.push({
        id: "dob",
        title: "What’s your date of birth?",
        blurb:
          "Enter your full date of birth, or just a year or month. The more information, the more you can be identified from.",
        kind: "dob",
        questionIds: fields.map(([id]) => id),
      });
      resultLabels.dob = "Date of birth";
      continue;
    }

    const copy = QUESTION_TEXT[attr] ?? { title: attr, resultLabel: attr };
    const id = slugify(attr);
    const options = dedupeOptionIds(buildOptions(attr, model, population));
    if (options.length === 0) continue;
    questions.push({
      id,
      attr,
      kind: "single",
      title: copy.title,
      blurb: copy.blurb,
      options,
    });
    steps.push({
      id,
      title: copy.title,
      blurb: copy.blurb,
      kind: "single",
      questionIds: [id],
    });
    resultLabels[id] = copy.resultLabel;
  }

  return {
    model,
    iso3,
    countryName,
    population,
    questions,
    steps,
    resultLabels,
  };
};

export const isAnswered = (
  question: Question,
  answer: string | undefined,
): boolean => {
  if (answer == null || answer === "") return false;
  if (question.kind === "dob_year") return validYear(readNum(answer));
  if (question.kind === "dob_month") return validMonth(readNum(answer));
  if (question.kind === "dob_day") return validDay(readNum(answer));
  return question.options.some((option) => option.id === answer);
};

/** Share of the country giving the same answer, or 1 if the question is unanswered. */
export const computeShare = (
  quiz: Quiz,
  question: Question,
  answers: Record<string, string>,
): number => {
  const answer = answers[question.id];
  if (!isAnswered(question, answer)) return 1;
  if (question.kind === "dob_year")
    return ageShare(quiz.model, ageToday(readDob(answers)));
  if (question.kind === "dob_month") return 1 / 12;
  if (question.kind === "dob_day") return dayShare(readDob(answers));
  return question.options.find((option) => option.id === answer)?.share ?? 1;
};

const answerText = (
  question: Question,
  answers: Record<string, string>,
): string => {
  const answer = answers[question.id];
  if (question.kind === "single") {
    return (
      question.options.find((option) => option.id === answer)?.label ?? "—"
    );
  }
  const number = readNum(answer);
  if (question.kind === "dob_day" && !answers.dob_month)
    return `Day ${number}${answers.dob_year ? "," : ""}`;
  return question.kind === "dob_month" ? MONTHS[number - 1] : String(number);
};

// Chips, result rows and toggles all represent one step, even when it has several fields.
export const answeredSteps = (quiz: Quiz, answers: Record<string, string>) =>
  quiz.steps.flatMap((step, stepIndex) => {
    const fields = quiz.questions.filter(
      (q) => step.questionIds.includes(q.id) && isAnswered(q, answers[q.id]),
    );
    if (!fields.length) return [];
    return [
      {
        id: step.id,
        stepIndex,
        label: quiz.resultLabels[step.id],
        value: fields.map((q) => answerText(q, answers)).join(" "),
        share: fields.reduce(
          (share, q) => share * computeShare(quiz, q, answers),
          1,
        ),
      },
    ];
  });

export const answerIndices = (
  quiz: Quiz,
  answers: Record<string, string>,
  enabled: Record<string, boolean>,
): number[] =>
  quiz.model.avail_var.map((attr) => {
    const question = quiz.questions.find(
      (candidate) => candidate.attr === attr,
    );
    if (
      !question ||
      enabled[question.kind === "dob_year" ? "dob" : question.id] === false
    )
      return Number.NaN;
    if (question.kind === "dob_year") {
      const dob = readDob(answers);
      return validYear(dob.year)
        ? ageIndex(quiz.model, ageToday(dob))
        : Number.NaN;
    }
    return (
      question.options.find((option) => option.id === answers[question.id])
        ?.index ?? Number.NaN
    );
  });

export const shareScales = (
  quiz: Quiz,
  answers: Record<string, string>,
  enabled: Record<string, boolean>,
): number[] =>
  quiz.model.avail_var.map((attr) => {
    if (attr !== AGE_ATTR || enabled.dob === false) return 1;
    const dob = readDob(answers);
    const years = validYear(dob.year)
      ? ageSpanYears(quiz.model, ageToday(dob))
      : 1;
    const months = validMonth(dob.month) ? 12 : 1;
    return dayShare(dob) / months / years;
  });

export const crowdRemaining = (
  quiz: Quiz,
  answers: Record<string, string>,
  questions = quiz.questions,
): number => {
  let remaining = quiz.population;
  for (const question of questions)
    remaining *= computeShare(quiz, question, answers);
  return Math.max(1, Math.round(remaining));
};
