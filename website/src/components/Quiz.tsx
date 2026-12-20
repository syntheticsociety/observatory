import type { ComponentChildren, Ref } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { computeFor, throughStep } from "../data/estimates";
import { availableCountries as countries } from "../data/loadModel";
import {
  answeredSteps,
  crowdRemaining,
  dobError,
  filterOptions,
  type Quiz as QuizData,
  type QuizStep,
} from "../data/quiz";
import * as store from "../lib/store";
import { useUniquenessClient } from "../workers/uniquenessClient";
import DotField from "./DotField";
import ResultBreakdown from "./ResultBreakdown";

const fmt = (n: number) => n.toLocaleString("en-US");
const onlyDigits = (s: string, max: number) => s.replace(/\D/g, "").slice(0, max);

function ProgressBar({ total, index }: { total: number; index: number }) {
  return (
    <div
      class="grid items-center gap-1.5"
      style={{ gridTemplateColumns: `repeat(${total},minmax(0,1fr)) auto` }}
      role="progressbar"
      aria-label="Quiz progress"
      aria-valuetext={`Step ${index + 1} of ${total}`}
      aria-valuenow={index + 1}
      aria-valuemin={1}
      aria-valuemax={total}
    >
      {Array.from({ length: total }, (_, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: a segment is nothing but its position
          key={i}
          class={`h-1.5 ${i === index ? "bg-lavender-800" : i < index ? "bg-black" : "bg-grey-200"}`}
        />
      ))}
      <span class="ml-2 text-sm tabular-nums">
        Step {index + 1} of {total}
      </span>
    </div>
  );
}

type AnswerChipProps = { label: string; value: string; onClick: () => void };

function AnswerChip({ label, value, onClick }: AnswerChipProps) {
  return (
    <button type="button" onClick={onClick} aria-label={`Edit ${label}: ${value}`} class="chip">
      <span>{label === "Date of birth" ? "DoB" : label}</span>
      <strong class="font-semibold">{value}</strong>
    </button>
  );
}

type QuizProps = { countryStats: Record<string, { population: number; total: number }> };

function useQuizCount(quiz: QuizData | null, index: number, answers: Record<string, string>) {
  const ready = useUniquenessClient(quiz);
  const [count, setCount] = useState<{ step: QuizStep; answers: typeof answers; crowd: number | null }>();
  const step = quiz?.steps[index];

  useEffect(() => {
    if (!quiz || !step) return;
    let stopped = false;
    const run = async () => {
      const client = await ready.current;
      if (!client || stopped) return;
      const { matchProb } = await computeFor(client, quiz, answers, throughStep(quiz, index));
      if (!stopped) setCount({ step, answers, crowd: crowdRemaining(quiz.population, matchProb) });
    };
    run().catch(() => {
      if (!stopped) setCount({ step, answers, crowd: null });
    });
    return () => {
      stopped = true;
    };
  }, [ready, quiz, step, index, answers]);

  return count && count.step === step && count.answers === answers ? count.crowd : undefined;
}

export default function Quiz({ countryStats }: QuizProps) {
  const { country, chosen, index, result } = store.position.value;
  const quiz = chosen ? store.quiz.value : null;
  const heading = useRef<HTMLHeadingElement>(null);
  const [blocked, setBlocked] = useState(false);
  const stepKey = !chosen ? "country" : result ? "result" : quiz?.steps[index];
  const shownStep = useRef(stepKey);
  const answers = store.answers.value;
  const crowd = useQuizCount(result ? null : quiz, index, answers);

  useLayoutEffect(store.connectQuiz, []);
  useLayoutEffect(() => {
    if (shownStep.current !== stepKey) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
      setBlocked(false);
    }
    shownStep.current = stepKey;
  }, [stepKey]);

  if (!chosen) {
    return <CountryStep key={country} ref={heading} country={country} countryStats={countryStats} />;
  }

  if (!quiz) {
    const failed = store.quizError.value;
    return (
      <div class="flex flex-col items-start gap-6 pt-6 page-width md:pt-16" role={failed ? "alert" : "status"}>
        <h1>{failed ? "We couldn’t load data for that country." : "Loading census data…"}</h1>
        {failed && (
          <button type="button" onClick={store.editCountry} class="button">
            Choose another country
          </button>
        )}
      </div>
    );
  }

  if (result) return <ResultBreakdown quiz={quiz} answers={answers} />;

  const { steps } = quiz;
  const total = steps.length;
  const step = steps[index];
  const hasAnswer = step.questionIds.some((id) => answers[id]);
  const action = !hasAnswer ? "Skip" : index === total - 1 ? "See result" : "Continue";
  const answeredChips = answeredSteps(quiz, answers).filter((chip) => chip.stepIndex < index);

  return (
    <StepForm
      ref={heading}
      title={step.title}
      index={index + 1}
      total={total + 1}
      crowd={crowd}
      action={action}
      onSubmit={() => {
        if (step.kind === "dob" && hasAnswer && dobError(answers)) setBlocked(true);
        else store.nextStep();
      }}
      controls={
        <>
          <button type="button" class="button-text mr-auto text-left" onClick={store.previousStep}>
            {index === 0 ? (
              <>
                <span class="hidden min-[24rem]:inline">← Change country</span>
                <span class="min-[24rem]:hidden">← Previous</span>
              </>
            ) : (
              "← Previous"
            )}
          </button>
          {hasAnswer && (
            <button
              type="button"
              class="button-text shrink-0"
              onClick={() => {
                store.clearAnswers(step.questionIds);
                setBlocked(false);
                heading.current?.focus();
              }}
            >
              Clear answer
            </button>
          )}
        </>
      }
      chips={
        <>
          <AnswerChip label="Country" value={quiz.countryName} onClick={store.editCountry} />
          {answeredChips.map((chip) => (
            <AnswerChip
              key={chip.id}
              label={chip.label}
              value={chip.value}
              onClick={() => store.goToStep(chip.stepIndex)}
            />
          ))}
        </>
      }
    >
      {step.blurb && <p class="mb-4 max-w-md text-pretty text-paragraph md:mb-6">{step.blurb}</p>}
      {step.kind === "dob" ? (
        <DobInputs answers={answers} blocked={blocked && hasAnswer} />
      ) : (
        <SingleSelect key={step.id} step={step} selectedId={answers[step.id]} />
      )}
    </StepForm>
  );
}

type StepFormProps = {
  ref: Ref<HTMLHeadingElement>;
  title: string;
  index: number;
  total: number;
  crowd: number | null | undefined;
  action: string;
  onSubmit: () => void;
  controls?: ComponentChildren;
  chips?: ComponentChildren;
  children: ComponentChildren;
};

function StepForm({ ref, title, index, total, crowd, action, onSubmit, controls, chips, children }: StepFormProps) {
  const label = index === 0 ? "total population" : crowd === 1 ? "possible match (you)" : "possible matches";
  return (
    <div class="flex flex-col gap-3 pt-4 page-width md:gap-6 md:pt-8">
      <ProgressBar total={total} index={index} />
      <form
        class="grid grid-cols-1 gap-4 [--panel-height:clamp(12rem,100svh-30rem,22rem)] md:grid-cols-2 md:gap-x-8 md:gap-y-6 md:[--panel-height:clamp(15rem,100svh-27rem,22rem)] lg:gap-x-12"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <div
          class="sticky top-0 z-10 flex items-baseline gap-1.5 border-b bg-grey-50 py-2 md:static md:block md:self-center md:border-0 md:py-0"
          role="status"
          aria-busy={crowd === undefined}
        >
          <p class="font-serif text-2xl leading-none md:text-5xl md:font-light lg:text-7xl">
            {crowd == null ? "\u00a0" : fmt(crowd)}
          </p>
          <p class="text-sm md:text-xl">{crowd == null ? "\u00a0" : label}</p>
        </div>
        <div class="panel h-24 self-start md:col-start-1 md:row-start-2 md:h-(--panel-height) max-md:[&>svg]:mx-auto max-md:[&>svg]:max-w-sm">
          {crowd != null && <DotField crowd={crowd} fit />}
        </div>
        <h1 ref={ref} tabIndex={-1} class="scroll-mt-32 self-center text-3xl lg:text-4xl">
          {title}
        </h1>
        <div class="flex min-h-(--panel-height) min-w-0 flex-col md:col-start-2 md:row-start-2">{children}</div>
        <div class="flex items-center justify-end gap-2 self-start border-t pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-[22rem]:-mx-2 md:col-start-2 md:row-start-3 md:border-0 md:py-0 lg:gap-3">
          {controls}
          <button type="submit" class="button shrink-0 max-[25rem]:px-2">
            {action} →
          </button>
        </div>
        {chips && (
          <div class="flex flex-wrap items-center gap-2 self-start md:col-start-1 md:row-start-3 md:py-1">{chips}</div>
        )}
      </form>
    </div>
  );
}

function CountryStep({ ref, country, countryStats }: QuizProps & { ref: Ref<HTMLHeadingElement>; country: string }) {
  const [pickedCountry, setPickedCountry] = useState(country);
  const { total, population } = countryStats[pickedCountry];
  return (
    <StepForm
      ref={ref}
      title="Which country do you live in?"
      index={0}
      total={total}
      crowd={population}
      action="Continue"
      onSubmit={() => store.chooseCountry(pickedCountry)}
    >
      <p class="mb-6 max-w-lg text-lead">
        Pick your country, and we’ll ask a few everyday questions to see how many people share your answers. You can
        skip any question, and nothing is stored or leaves your computer.
      </p>
      <label for="country" class="text-sm">
        Country of residence
      </label>
      {/* We use appearance-none to prevent WebKit from painting its own opaque control background */}
      <div class="relative mt-2">
        <select
          id="country"
          name="country"
          autocomplete="country-name"
          class="select w-full appearance-none pr-11"
          value={pickedCountry}
          onChange={(e) => setPickedCountry(e.currentTarget.value)}
        >
          {countries.map((country) => (
            <option key={country.iso3} value={country.iso3}>
              {country.name}
            </option>
          ))}
        </select>
        <svg
          class="pointer-events-none absolute inset-y-0 right-4 my-auto size-4"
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
    </StepForm>
  );
}

type SingleSelectProps = { step: Extract<QuizStep, { kind: "single" }>; selectedId?: string };

function SingleSelect({ step, selectedId }: SingleSelectProps) {
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [atEnd, setAtEnd] = useState(false);

  useLayoutEffect(() => {
    const container = panel.current;
    const viewport = list.current;
    const grid = viewport?.firstElementChild;
    if (!container || !viewport || !grid) return;

    const measure = () => {
      const height = container.clientHeight;
      const scrollable = grid.clientHeight > height;
      // Leave space for the scroll control and end the first view on a complete row.
      const room = height - 44;
      const rows = Array.from(grid.querySelectorAll("label"));
      const last = rows.findLast((row) => row.offsetTop + row.offsetHeight <= room);
      viewport.style.height = scrollable ? `${last ? last.offsetTop + last.offsetHeight : room}px` : "100%";
      setOverflow(scrollable);
      setAtEnd(viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 1);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(grid);
    measure();
    // When returning to a question, show the previous answer even if it was off the first screen.
    const checked = viewport.querySelector("input:checked")?.parentElement;
    if (checked && checked.offsetTop + checked.offsetHeight > viewport.clientHeight) {
      viewport.scrollTop = checked.offsetTop;
    }
    return () => observer.disconnect();
  }, []);

  const showMore = () => {
    const viewport = list.current;
    if (!viewport) return;
    if (atEnd) {
      viewport.scrollTop = 0;
      return;
    }
    // A wrapping label can straddle two pages. Start the next page with that row.
    const bottom = viewport.scrollTop + viewport.clientHeight;
    const next = Array.from(viewport.querySelectorAll("label")).find(
      (row) => row.offsetTop + row.offsetHeight > bottom + 1,
    );
    viewport.scrollTop = next && next.offsetTop > viewport.scrollTop ? next.offsetTop : bottom;
  };

  const searchable = step.options.length >= 16;
  const options = filterOptions(step.options, query);
  const prompt = step.attr === "Home location" ? "Search locations" : "Search answers";
  return (
    <>
      {searchable && (
        <>
          <input
            type="search"
            value={query}
            aria-label={prompt}
            placeholder={prompt}
            autocomplete="off"
            class="text-input w-full scroll-mt-28 placeholder:text-black"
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
          <p role="status" class="my-2 text-sm">
            {options.length === 0 && "No matches. Try another search."}
          </p>
        </>
      )}
      <div class="relative min-h-40 flex-1" ref={panel}>
        <div
          ref={list}
          class="absolute inset-x-0 top-0 h-full snap-y overflow-y-auto"
          onScroll={({ currentTarget }) =>
            setAtEnd(currentTarget.scrollTop + currentTarget.clientHeight >= currentTarget.scrollHeight - 1)
          }
        >
          <div
            role="radiogroup"
            aria-label={step.title}
            class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-2"
          >
            {options.map((option) => (
              <label key={option.id} class="radio-card snap-start">
                <input
                  type="radio"
                  name={step.id}
                  class="size-4 shrink-0"
                  checked={option.id === selectedId}
                  onChange={() => store.setAnswer(step.id, option.id)}
                />
                <span class="min-w-0 font-semibold wrap-break-word">{option.label.replaceAll("/", "/\u200B")}</span>
                <span class="ml-auto shrink-0 text-sm">{option.crowdLabel}</span>
              </label>
            ))}
          </div>
        </div>
        {overflow && (
          <button
            type="button"
            class="button-text absolute inset-x-0 bottom-0 text-sm underline-offset-4"
            onClick={showMore}
          >
            {atEnd ? "Back to top ↑" : "More options ↓"}
          </button>
        )}
      </div>
    </>
  );
}

function DobInputs({ answers, blocked }: { answers: Record<string, string>; blocked: boolean }) {
  const fields = [
    { id: "dob_day", label: "Day", autocomplete: "bday-day", maxLength: 2, width: "w-16" },
    { id: "dob_month", label: "Month", autocomplete: "bday-month", maxLength: 2, width: "w-16" },
    { id: "dob_year", label: "Year", autocomplete: "bday-year", maxLength: 4, width: "w-24" },
  ] as const;
  const error = blocked ? dobError(answers) : null;

  return (
    <fieldset>
      <legend class="sr-only">Date of birth</legend>
      <div class="flex items-end gap-4">
        {fields.map(({ id, label, autocomplete, maxLength, width }) => (
          <div key={id} class="flex flex-col gap-2">
            <label for={id} class="text-sm">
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
              class={`text-input ${width} text-center`}
              value={answers[id] ?? ""}
              onInput={(event) => store.setAnswer(id, onlyDigits(event.currentTarget.value, maxLength))}
            />
          </div>
        ))}
      </div>
      {error && (
        <p id="dob-error" role="alert" class="mt-3 text-sm font-semibold">
          {error}
        </p>
      )}
    </fieldset>
  );
}
