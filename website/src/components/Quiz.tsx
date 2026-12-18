import { signal } from "@preact/signals";
import type { Ref } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { availableCountries, DEFAULT_COUNTRY } from "../data/loadModel";
import { answerDisplay, dobError, filterOptions, isAnswered, isValidDob, stepAction } from "../data/quiz";
import {
  activeCountry,
  answers,
  chooseCountry,
  clearAnswers,
  countryChosen,
  crowdRemaining,
  currentIndex,
  editCountry,
  goToStep,
  quizError,
  quiz as quizSignal,
  setAnswer,
} from "../lib/store";
import DotField from "./DotField";
import Button from "./ui/Button";

const fmt = (n: number) => n.toLocaleString("en-US");
const onlyDigits = (s: string, max: number) => s.replace(/\D/g, "").slice(0, max);

const countries = availableCountries;
const pickedCountry = signal<string>(
  countries.some((country) => country.iso3 === activeCountry.value)
    ? activeCountry.value
    : (countries[0]?.iso3 ?? DEFAULT_COUNTRY),
);

function ProgressBar({ total, index }: { total: number; index: number }) {
  return (
    <div
      class="mb-3 grid gap-1.5 md:mb-8"
      style={{ gridTemplateColumns: `repeat(${total},minmax(0,1fr))` }}
      role="progressbar"
      aria-label="Quiz progress"
      aria-valuenow={index + 1}
      aria-valuemin={1}
      aria-valuemax={total}
    >
      {Array.from({ length: total }, (_, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: a segment is nothing but its position
          key={i}
          class={`h-1.5 rounded-full ${i === index ? "bg-accent-ink" : i < index ? "bg-ink" : "bg-ink/15"}`}
        />
      ))}
    </div>
  );
}

export default function Quiz() {
  const quiz = quizSignal.value;
  const heading = useRef<HTMLHeadingElement>(null);
  const [blocked, setBlocked] = useState(false);
  const stepKey = `${countryChosen.value}:${currentIndex.value}`;
  const shownStep = useRef(stepKey);

  useEffect(() => {
    if (shownStep.current !== stepKey) {
      heading.current?.focus();
      setBlocked(false);
    }
    shownStep.current = stepKey;
  }, [stepKey]);

  if (!countryChosen.value) {
    return (
      <div class="mx-auto max-w-7xl px-4 py-4 sm:px-6">
        <ProgressBar total={(quiz?.steps.length ?? 0) + 1} index={0} />
        <CountryStep headingRef={heading} />
      </div>
    );
  }

  if (!quiz) {
    return (
      <div class="mx-auto max-w-5xl px-6 py-20 text-center" role={quizError.value ? "alert" : "status"}>
        <h1 class="font-serif text-3xl text-ink">
          {quizError.value ? "We couldn’t load that country." : "Loading the country model…"}
        </h1>
        {quizError.value && (
          <Button variant="outline" type="button" onClick={editCountry} class="mt-6">
            Choose another country
          </Button>
        )}
      </div>
    );
  }

  const steps = quiz.steps;
  const total = steps.length;
  const questionById = (id: string) => quiz.questions.find((question) => question.id === id);
  const index = currentIndex.value;
  const step = steps[index];
  if (!step) return null;
  const crowd = crowdRemaining(answers.value);
  const last = index === total - 1;
  const action = stepAction(step, answers.value, last);
  const answered = steps
    .slice(0, index)
    .flatMap((earlier) => earlier.questionIds.map(questionById))
    .filter((question) => question != null)
    .filter((question) => isAnswered(question, answers.value[question.id]));

  const next = () => {
    if (step.kind === "dob" && action !== "Skip" && !isValidDob(answers.value)) {
      setBlocked(true);
      return;
    }
    if (last) {
      location.assign(`/result?country=${quiz.iso3}`);
      return;
    }
    goToStep(index + 1);
  };
  const prev = () => (index === 0 ? editCountry() : goToStep(index - 1));

  return (
    <div class="mx-auto max-w-7xl px-4 py-4 sm:px-6">
      {/* The country step comes before the questions, hence one extra */}
      <ProgressBar total={total + 1} index={index + 1} />

      <div class="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-12">
        <section class="min-w-0 md:order-2">
          <div class="flex min-h-7 items-center justify-between text-sm">
            <p class="text-ink/70">
              Question {index + 1} of {total}
            </p>
            {action !== "Skip" && (
              <button
                type="button"
                class="-my-2 min-h-11 cursor-pointer underline underline-offset-4"
                onClick={() => {
                  clearAnswers(step.questionIds);
                  setBlocked(false);
                  heading.current?.focus();
                }}
              >
                Clear answer
              </button>
            )}
          </div>
          <h1 ref={heading} tabIndex={-1} class="mt-1 scroll-mt-32 font-semibold text-3xl text-ink md:mt-2 md:text-4xl">
            {step.title}
          </h1>
          {step.blurb && <p class="mt-4 max-w-md text-ink/75 text-sm">{step.blurb}</p>}

          <form
            onSubmit={(event) => {
              event.preventDefault();
              next();
            }}
          >
            {step.kind === "dob" ? (
              <DobInputs blocked={blocked && action !== "Skip"} />
            ) : (
              <SingleSelect key={step.id} stepId={step.id} />
            )}

            <div class="sticky bottom-0 z-10 mt-3 flex items-center justify-between gap-2 border-ink/15 border-t bg-bg pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:mt-8 md:border-0 md:py-0">
              <Button variant="text" type="button" onClick={prev}>
                {index === 0 ? "← Change country" : "← Previous"}
              </Button>
              <Button type="submit">{action} →</Button>
            </div>
          </form>
        </section>

        <section class="contents md:order-1 md:block">
          <div class="sticky top-0 z-10 order-first flex items-center justify-between gap-3 border-ink/15 border-b bg-bg py-2 md:static md:block md:border-0 md:py-0">
            <p class="text-ink/70 text-xs uppercase tracking-wide">{quiz.countryName}</p>
            <div class="shrink-0 text-right md:mt-2 md:text-left" role="status">
              <p class="font-medium font-serif text-2xl text-ink leading-none md:text-5xl lg:text-7xl">{fmt(crowd)}</p>
              <p class="text-ink text-sm md:text-xl">
                <span class="md:hidden">{crowd === 1 ? "possible match" : "possible matches"}</span>
                <span class="hidden md:inline">{crowd === 1 ? "person" : "people"} who could be you</span>
              </p>
            </div>
          </div>

          <div class="overflow-hidden md:mt-6">
            <DotField variant="black" crowd={crowd} />
          </div>

          <div class="flex flex-wrap gap-2 md:mt-5">
            {answered.map((question) => {
              const { label } = answerDisplay(quiz, question, answers.value);
              return (
                <span key={question.id} class="rounded-md bg-ink/5 px-3 py-1.5 text-ink text-xs">
                  <span class="text-ink/70">{quiz.resultLabels[question.id]} </span>
                  <strong class="font-semibold">{label}</strong>
                </span>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

function CountryStep({ headingRef }: { headingRef: Ref<HTMLHeadingElement> }) {
  const start = () => {
    if (pickedCountry.value) chooseCountry(pickedCountry.value);
  };
  return (
    <div class="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-12">
      <section>
        <p class="text-ink/70 text-xs uppercase tracking-wide">Step 1</p>
        <h1 ref={headingRef} tabIndex={-1} class="mt-2 font-semibold text-3xl text-ink md:text-4xl">
          Which country are you in?
        </h1>
        <p class="mt-4 max-w-md text-ink/75 text-sm">
          Pick where you live, and we’ll ask a handful of everyday details to compare you against everyone in your
          country. You can skip any question.
        </p>
      </section>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          start();
        }}
      >
        <label for="country" class="text-ink/70 text-sm">
          Country of residence
        </label>
        {/* We use appearance-none to prevent WebKit from painting its own opaque control background */}
        <div class="relative mt-2">
          <select
            id="country"
            autocomplete="country-name"
            class="block w-full appearance-none border border-ink bg-transparent py-3 pr-11 pl-4 font-semibold text-base text-ink focus-visible:outline-2 focus-visible:outline-ink focus-visible:outline-offset-2"
            value={pickedCountry.value}
            onChange={(e) => {
              pickedCountry.value = (e.target as HTMLSelectElement).value;
            }}
          >
            {countries.map((country) => (
              <option key={country.iso3} value={country.iso3}>
                {country.name}
              </option>
            ))}
          </select>
          <svg
            class="pointer-events-none absolute inset-y-0 right-4 my-auto h-4 w-4 text-ink"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </div>
        <p class="mt-2 text-ink/70 text-sm">
          {countries.length} {countries.length === 1 ? "country" : "countries"} available.
        </p>

        <div class="mt-8 flex justify-end">
          <Button type="submit">Continue →</Button>
        </div>
      </form>
    </div>
  );
}

function SingleSelect({ stepId }: { stepId: string }) {
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const question = quizSignal.value?.questions.find((candidate) => candidate.id === stepId);
  if (!question) return null;
  const selected = question.options.find((option) => option.id === answers.value[question.id]);
  const searchable = question.options.length >= 12;
  const options = filterOptions(question.options, query);
  const prompt = question.attr === "Home location" ? "Search locations" : "Search answers";
  return (
    <fieldset class="mt-4 min-w-0 md:mt-6">
      <legend class="sr-only">{question.title}</legend>
      {searchable && (
        <>
          <input
            type="search"
            value={query}
            aria-label={prompt}
            placeholder={prompt}
            autocomplete="off"
            class="min-h-11 w-full scroll-mt-28 border border-ink bg-transparent px-3 text-base placeholder:text-ink/70 focus-visible:outline-2 focus-visible:outline-ink focus-visible:outline-offset-2"
            onInput={(event) => {
              setQuery(event.currentTarget.value);
              if (list.current) list.current.scrollTop = 0;
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              list.current?.querySelector("input")?.focus();
            }}
          />
          <p role="status" class="my-2 text-ink/75 text-sm">
            {options.length
              ? `${options.length} ${options.length === 1 ? "option" : "options"}`
              : "No matches. Try another search."}
            {selected && ` · Selected ${selected.label}`}
          </p>
        </>
      )}
      <div
        ref={list}
        class={`grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-2 ${searchable ? "max-h-[clamp(12rem,40svh,24rem)] overflow-y-auto" : ""}`}
      >
        {options.map((option) => (
          <label
            key={option.id}
            class={`flex min-h-11 cursor-pointer items-center gap-3 border px-3 py-2.5 text-sm transition has-focus-visible:outline-2 has-focus-visible:outline-ink has-focus-visible:-outline-offset-2 md:px-4 md:py-3 ${
              option === selected ? "border-accent-ink bg-accent/30 text-navy" : "border-ink text-navy hover:bg-ink/20"
            }`}
          >
            <input
              type="radio"
              name={question.id}
              class="size-4 shrink-0 cursor-pointer scroll-mt-28 scroll-mb-24 accent-accent-ink"
              checked={option === selected}
              onChange={() => setAnswer(question.id, option.id)}
            />
            <span class="wrap-anywhere font-semibold">{option.label}</span>
            <span class="ml-auto shrink-0 text-xs opacity-80">{option.crowdLabel}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function DobInputs({ blocked }: { blocked: boolean }) {
  const inputClass =
    // We use 16px text to prevent iOS Safari from zooming in when focusing on a field
    "block border border-ink bg-transparent px-3 py-2.5 text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-ink focus-visible:outline-offset-2";
  const fields = [
    { id: "dob_day", label: "Day", autocomplete: "bday-day", maxLength: 2, width: "w-16" },
    { id: "dob_month", label: "Month", autocomplete: "bday-month", maxLength: 2, width: "w-16" },
    { id: "dob_year", label: "Year", autocomplete: "bday-year", maxLength: 4, width: "w-24" },
  ] as const;
  const error = blocked ? dobError(answers.value) : null;

  return (
    <fieldset class="mt-6">
      <legend class="sr-only">Date of birth</legend>
      <div class="flex items-end gap-4">
        {fields.map(({ id, label, autocomplete, maxLength, width }) => (
          <div key={id}>
            <label for={id} class="mb-2 block text-ink text-sm">
              {label}
            </label>
            <input
              id={id}
              type="text"
              inputmode="numeric"
              autocomplete={autocomplete}
              pattern="[0-9]*"
              maxlength={maxLength}
              aria-invalid={!!error}
              aria-describedby={error ? "dob-error" : undefined}
              class={`${inputClass} ${width} text-center`}
              value={answers.value[id] ?? ""}
              onInput={(event) => setAnswer(id, onlyDigits((event.target as HTMLInputElement).value, maxLength))}
            />
          </div>
        ))}
      </div>
      {error && (
        <p id="dob-error" role="alert" class="mt-3 font-semibold text-ink text-sm">
          {error}
        </p>
      )}
    </fieldset>
  );
}
