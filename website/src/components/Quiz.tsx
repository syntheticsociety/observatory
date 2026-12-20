import type { ComponentChildren, Ref } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { availableCountries as countries } from "../data/loadModel";
import { answeredSteps, crowdRemaining, dobError, filterOptions, isValidDob } from "../data/quiz";
import * as store from "../lib/store";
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

export default function Quiz({ countryStats }: QuizProps) {
  const quiz = store.quiz.value;
  const answers = store.answers.value;
  const { country, chosen, index, result } = store.position.value;
  const heading = useRef<HTMLHeadingElement>(null);
  const [blocked, setBlocked] = useState(false);
  const stepKey = !chosen ? "country" : result ? "result" : quiz?.steps[index];
  const shownStep = useRef(stepKey);

  useEffect(() => {
    if (shownStep.current !== stepKey) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
      setBlocked(false);
    }
    shownStep.current = stepKey;
  }, [stepKey]);

  if (!chosen) {
    return <CountryStep key={country} headingRef={heading} countryStats={countryStats} />;
  }

  if (!quiz) {
    const failed = store.quizError.value;
    return (
      <div class="page-width flex flex-col items-start gap-6 pt-6 md:pt-16" role={failed ? "alert" : "status"}>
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

  const { steps, questions } = quiz;
  const total = steps.length;
  const step = steps[index];
  const hasAnswer = step.questionIds.some((id) => answers[id]);
  const action = !hasAnswer ? "Skip" : index === total - 1 ? "See result" : "Continue";
  const visibleIds = new Set(steps.slice(0, index + 1).flatMap((s) => s.questionIds));
  const visible = questions.filter(({ id }) => visibleIds.has(id));
  const crowd = crowdRemaining(quiz, answers, visible);
  const answeredChips = answeredSteps(quiz, answers).filter((chip) => chip.stepIndex < index);

  return (
    <StepForm
      headingRef={heading}
      title={step.title}
      index={index + 1}
      total={total + 1}
      crowd={crowd}
      action={action}
      onSubmit={() => {
        if (step.kind === "dob" && hasAnswer && !isValidDob(answers)) setBlocked(true);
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
        <DobInputs blocked={blocked && hasAnswer} />
      ) : (
        <SingleSelect key={step.id} stepId={step.id} />
      )}
    </StepForm>
  );
}

type StepFormProps = {
  headingRef: Ref<HTMLHeadingElement>;
  title: string;
  index: number;
  total: number;
  crowd: number;
  action: string;
  onSubmit: () => void;
  controls?: ComponentChildren;
  chips?: ComponentChildren;
  children: ComponentChildren;
};

function StepForm({
  headingRef,
  title,
  index,
  total,
  crowd,
  action,
  onSubmit,
  controls,
  chips,
  children,
}: StepFormProps) {
  return (
    <div class="page-width flex flex-col gap-3 pt-4 md:gap-6 md:pt-8">
      <ProgressBar total={total} index={index} />
      <form
        class="grid grid-cols-1 gap-4 [--panel-height:clamp(12rem,100svh-30rem,22rem)] md:grid-cols-2 md:gap-x-8 md:gap-y-6 lg:gap-x-12 md:[--panel-height:clamp(15rem,100svh-27rem,22rem)]"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <div
          class="sticky top-0 z-10 flex items-baseline gap-1.5 border-b bg-grey-50 py-2 md:static md:block md:self-center md:border-0 md:py-0"
          role="status"
        >
          <p class="font-serif text-2xl leading-none md:font-light md:text-5xl lg:text-7xl">{fmt(crowd)}</p>
          <p class="text-sm md:text-xl">
            {index === 0 ? "total population" : crowd === 1 ? "possible match (you)" : "possible matches"}
          </p>
        </div>
        <div class="panel h-24 self-start md:col-start-1 md:row-start-2 md:h-(--panel-height) max-md:[&>svg]:mx-auto max-md:[&>svg]:max-w-sm">
          <DotField crowd={crowd} fit />
        </div>
        <h1 ref={headingRef} tabIndex={-1} class="scroll-mt-32 self-center text-3xl lg:text-4xl">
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

function CountryStep({ headingRef, countryStats }: QuizProps & { headingRef: Ref<HTMLHeadingElement> }) {
  const [pickedCountry, setPickedCountry] = useState(store.position.value.country);
  const { total, population } = countryStats[pickedCountry];
  return (
    <StepForm
      headingRef={headingRef}
      title="Which country do you live in?"
      index={0}
      total={total}
      crowd={population}
      action="Continue"
      onSubmit={() => store.chooseCountry(pickedCountry)}
    >
      <p class="mb-6 max-w-lg text-lead">
        Pick your country, and we’ll ask a few everyday questions to see how many people share your answers.
        You can skip any question, and nothing is stored or leaves your computer.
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

function SingleSelect({ stepId }: { stepId: string }) {
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [atEnd, setAtEnd] = useState(false);
  const question = store.quiz.value?.questions.find((candidate) => candidate.id === stepId);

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

  if (!question) return null;
  const selected = question.options.find((option) => option.id === store.answers.value[question.id]);
  const searchable = question.options.length >= 16;
  const options = filterOptions(question.options, query);
  const prompt = question.attr === "Home location" ? "Search locations" : "Search answers";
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
            class="w-full scroll-mt-28 text-input placeholder:text-black"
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
            aria-label={question.title}
            class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-2"
          >
            {options.map((option) => (
              <label key={option.id} class="radio-card snap-start">
                <input
                  type="radio"
                  name={question.id}
                  class="size-4 shrink-0"
                  checked={option === selected}
                  onChange={() => store.setAnswer(question.id, option.id)}
                />
                <span class="wrap-break-word min-w-0 font-semibold">{option.label.replaceAll("/", "/\u200B")}</span>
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

function DobInputs({ blocked }: { blocked: boolean }) {
  const fields = [
    { id: "dob_day", label: "Day", autocomplete: "bday-day", maxLength: 2, width: "w-16" },
    { id: "dob_month", label: "Month", autocomplete: "bday-month", maxLength: 2, width: "w-16" },
    { id: "dob_year", label: "Year", autocomplete: "bday-year", maxLength: 4, width: "w-24" },
  ] as const;
  const error = blocked ? dobError(store.answers.value) : null;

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
              value={store.answers.value[id] ?? ""}
              onInput={(event) => store.setAnswer(id, onlyDigits(event.currentTarget.value, maxLength))}
            />
          </div>
        ))}
      </div>
      {error && (
        <p id="dob-error" role="alert" class="mt-3 font-semibold text-sm">
          {error}
        </p>
      )}
    </fieldset>
  );
}
