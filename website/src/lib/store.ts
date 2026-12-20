import { batch, effect, signal } from "@preact/signals";
import * as z from "zod/mini";
import { DEFAULT_COUNTRY, hasCountryModel, loadCountryModel } from "../data/loadModel";
import { buildQuiz, type Quiz } from "../data/quiz";

const DRAFT_KEY = "ooa.draft";
const stepFields = { country: z.string(), chosen: z.boolean(), index: z.int(), result: z._default(z.boolean(), false) };
const draftSchema = z.object({ ...stepFields, answers: z.record(z.string(), z.string()) });
// Depth counts history entries pushed in this tab. Answers belong only in the draft.
const positionSchema = z.object({ ...stepFields, depth: z.int() });
type Position = z.infer<typeof positionSchema>;

const start = (country: string, chosen = false): Position => ({ country, chosen, index: 0, result: false, depth: 0 });

export const position = signal(start(DEFAULT_COUNTRY));
export const answers = signal<Record<string, string>>({});
export const quiz = signal<Quiz | null>(null);
export const quizError = signal(false);

const readDraft = () => {
  try {
    return draftSchema.parse(JSON.parse(window.sessionStorage.getItem(DRAFT_KEY) ?? "null"));
  } catch {
    return null;
  }
};

const initialPosition = (draft: ReturnType<typeof readDraft>): Position => {
  const url = new URL(window.location.href);
  const requested = url.searchParams.get("country")?.toUpperCase();
  const entry = positionSchema.safeParse(window.history.state).data;
  const country = requested ?? entry?.country ?? draft?.country ?? DEFAULT_COUNTRY;
  if (!hasCountryModel(country)) return start(DEFAULT_COUNTRY);

  const saved = draft?.country === country ? draft : null;
  const previous = entry?.country === country ? entry : null;
  const step = previous ?? saved;
  if (!requested && !step?.chosen) return start(country);
  return {
    country,
    chosen: true,
    index: step?.index ?? 0,
    depth: previous?.depth ?? 0,
    result: /^\/result\/?$/.test(url.pathname) && !!saved && !!step?.result,
  };
};

const show = (next: Position, method: "pushState" | "replaceState" = "replaceState") => {
  const { country, chosen, index } = next;
  // Saved steps can disappear when the country model changes
  const current = quiz.value && !quiz.value.steps[index] ? start(country, chosen) : next;
  position.value = current;
  const url = new URL(window.location.href);
  url.pathname = current.result ? "/result" : "/quiz";
  if (chosen) url.searchParams.set("country", country);
  else url.searchParams.delete("country");
  window.history[method](current, "", url.href);
  window.document.title = `${current.result ? "Your result" : "Take the quiz"} — Observatory of Anonymity`;
};

let request = 0;
const loadQuiz = async (country: string) => {
  const id = ++request;
  quiz.value = null;
  quizError.value = false;
  try {
    const model = await loadCountryModel(country);
    if (id !== request) return;
    const loaded = buildQuiz(model, country);
    if (!loaded.steps.length) throw new Error("No quiz questions");
    batch(() => {
      quiz.value = loaded;
      show(position.value);
    });
  } catch {
    if (id === request) quizError.value = true;
  }
};

const restoreStep = (next: Position) =>
  batch(() => {
    if (next.country !== position.value.country) answers.value = {};
    if (next.country !== quiz.value?.iso3) void loadQuiz(next.country);
    show(next);
  });

export const chooseCountry = (country: string) => {
  if (!hasCountryModel(country)) return;
  // Back returns to the picker with the selected country.
  const picker = start(country.toUpperCase());
  restoreStep(picker);
  show({ ...picker, chosen: true, depth: 1 }, "pushState");
};

export const nextStep = () => {
  const current = position.value;
  if (!quiz.value || current.result || !current.chosen) return;
  const result = current.index === quiz.value.steps.length - 1;
  const index = result ? current.index : current.index + 1;
  show({ ...current, index, result, depth: current.depth + 1 }, "pushState");
};

export const previousStep = () => {
  const current = position.value;
  if (current.depth > 0) return window.history.back();
  // A deep link or resumed draft can start midway through the quiz.
  show(current.index ? { ...current, index: current.index - 1 } : start(current.country));
};

export const goToStep = (index: number) => {
  const current = position.value;
  if (!quiz.value || !current.chosen || index < 0 || index >= quiz.value.steps.length || index === current.index) {
    return;
  }
  show({ ...current, index, result: false, depth: current.depth + 1 }, "pushState");
};

export const editCountry = () => show(start(position.value.country));

export const reset = () => {
  const { country, depth, index, result } = position.value;
  answers.value = {};
  // Reuse the first question's entry so Back skips the previous attempt when no jumps occurred.
  if (result && depth === index + 2) window.history.go(-index - 1);
  else show(start(country, true));
};

export const setAnswer = (questionId: string, optionId: string) => {
  if (!optionId) return clearAnswers([questionId]);
  answers.value = { ...answers.value, [questionId]: optionId };
};

export const clearAnswers = (ids: string[]) => {
  const next = { ...answers.value };
  for (const id of ids) delete next[id];
  answers.value = next;
};

// Restore browser state only after Preact has hydrated the static country picker
export const connectQuiz = () => {
  const scrollRestoration = window.history.scrollRestoration;
  window.history.scrollRestoration = "manual";
  const draft = readDraft();
  const initial = initialPosition(draft);
  batch(() => {
    restoreStep(initial);
    answers.value = draft?.country === initial.country ? draft.answers : {};
  });

  const onPopState = ({ state }: PopStateEvent) => {
    const entry = positionSchema.safeParse(state).data;
    restoreStep(entry && hasCountryModel(entry.country) ? entry : start(position.value.country));
  };
  window.addEventListener("popstate", onPopState);

  const stopSaving = effect(() => {
    const { country, chosen, index, result } = position.value;
    const draft = { country, chosen, index, result, answers: answers.value };
    try {
      window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // The quiz can still run in memory
    }
  });

  return () => {
    request++;
    stopSaving();
    window.removeEventListener("popstate", onPopState);
    window.history.scrollRestoration = scrollRestoration;
  };
};
