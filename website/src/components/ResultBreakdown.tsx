import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Quiz } from "../data/quiz";
import { answeredSteps, answerIndices, shareScales } from "../data/quiz";
import { reset } from "../lib/store";
import { createUniquenessClient, type UniquenessClient } from "../workers/uniquenessClient";

const DRAWS = 30;
const SEED = 42;
const LOADING_MESSAGE_DELAY = 600; // Small debounce to avoid a flash of text if the model loads quickly
const countriesWithArticle = new Set(["DOM", "GBR", "NLD", "PHL", "RUS", "USA"]);
const fmt = (n: number) => n.toLocaleString("en-US");
const pct = (value: number) => {
  if (value >= 0.1) return (value * 100).toFixed(1);
  if (value >= 0.0001) return (value * 100).toFixed(2);
  return value > 0 ? "<0.01" : "0";
};

const computeFor = (
  client: UniquenessClient,
  quiz: Quiz,
  answers: Record<string, string>,
  enabled: Record<string, boolean>,
) => client.compute(answerIndices(quiz, answers, enabled), shareScales(quiz, answers, enabled), DRAWS, SEED);

const resultTakeaway = (uniqueness: number, onCount: number, country: string, popLabel: string): string => {
  if (onCount === 0) {
    return `Check one or more answers above to see how quickly a few everyday details narrow down a population of ${popLabel}.`;
  }
  const detail = onCount === 1 ? "detail" : "details";
  if (uniqueness >= 0.8) {
    return `From just ${onCount} everyday ${detail}, you are very likely the only match in ${country}. Real-world “anonymised” datasets routinely include far more, such as postcodes, timestamps, or purchase histories, meaning anyone who finds a matching record can almost certain tell it’s yours.`;
  }
  if (uniqueness >= 0.1) {
    return `Even from ${onCount} basic ${detail}, there is already a real chance no one else in ${country} shares your profile. Adding one or two finer details, like a postcode, employer, or household size, would quickly narrow any remaining crowd down to you.`;
  }
  return `A low chance of being unique does not mean you are anonymous. This quiz only uses a handful of basic census details. Even if a thousands of people share these answers, real-world datasets have dozens or hundreds of extra details like postcodes, jobs, or purchase history, that quickly narrow the crowd down to you.`;
};

export default function ResultBreakdown({ quiz, answers }: { quiz: Quiz; answers: Record<string, string> }) {
  const answered = useMemo(() => answeredSteps(quiz, answers), [quiz, answers]);
  const [phase, setPhase] = useState<"loading" | "ready" | "empty" | "error">();
  const [current, setCurrent] = useState(0);
  const [enabled, setEnabled] = useState<Record<string, boolean>>({});
  const [recomputing, setRecomputing] = useState(false);
  const [toggleFailed, setToggleFailed] = useState(false);
  const client = useRef<UniquenessClient | null>(null);
  const latestToggle = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);

  // The result replaces the loading message, so move focus to announce it.
  useEffect(() => {
    if (phase === "ready" || phase === "empty") heading.current?.focus();
  }, [phase]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => setPhase((current) => current ?? "loading"), LOADING_MESSAGE_DELAY);

    const run = async () => {
      if (!answered.length) {
        setPhase("empty");
        return;
      }
      const worker = createUniquenessClient();
      client.current = worker;
      await worker.init(quiz.model, quiz.population);
      if (cancelled) return;
      const allEnabled = Object.fromEntries(answered.map(({ id }) => [id, true]));
      const base = await computeFor(worker, quiz, answers, allEnabled);
      if (cancelled) return;

      setEnabled(allEnabled);
      setCurrent(base);
      setPhase("ready");
    };

    run().catch(() => {
      if (!cancelled) setPhase("error");
    });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      client.current?.dispose();
      client.current = null;
    };
  }, [quiz, answers, answered]);

  if (!phase) return null;

  if (phase === "empty") {
    return (
      <div class="page-width flex flex-col items-start gap-6 pt-6 md:pt-16">
        <h1 ref={heading} tabIndex={-1}>
          You skipped every question.
        </h1>
        <p class="text-paragraph">
          You are clearly very anonymous, well done! Try answering at least one question now.
        </p>
        <button type="button" onClick={reset} class="button">
          Start again →
        </button>
      </div>
    );
  }

  if (phase !== "ready") {
    return (
      <div
        class="page-width flex flex-col items-start gap-6 pt-6 md:pt-16"
        role={phase === "error" ? "alert" : "status"}
      >
        <h1>{phase === "error" ? "We couldn’t calculate your result." : "Estimating your uniqueness…"}</h1>
        <p class="text-paragraph">
          {phase === "error"
            ? "Please retake the quiz and try again."
            : `Loading the ${quiz.countryName} census model.`}
        </p>
        {phase === "error" && (
          <button type="button" onClick={reset} class="button">
            Retake the quiz
          </button>
        )}
      </div>
    );
  }

  const applyEnabled = (next: Record<string, boolean>) => {
    const worker = client.current;
    if (!worker) return;
    const previous = enabled;
    const token = ++latestToggle.current;
    setEnabled(next);
    setRecomputing(true);
    computeFor(worker, quiz, answers, next)
      .then((value) => {
        if (token !== latestToggle.current) return;
        setCurrent(value);
        setRecomputing(false);
        setToggleFailed(false);
      })
      .catch(() => {
        if (token !== latestToggle.current || !client.current) return;
        setEnabled(previous);
        setRecomputing(false);
        setToggleFailed(true);
      });
  };

  const toggle = (stepId: string) => applyEnabled({ ...enabled, [stepId]: !enabled[stepId] });

  const currentPct = pct(current);
  const onCount = answered.filter(({ id }) => enabled[id]).length;
  const someOff = onCount < answered.length;
  const country = countriesWithArticle.has(quiz.iso3) ? `the ${quiz.countryName}` : quiz.countryName;

  // Shares multiply the further down the list, so each row shows the crowd left after it.
  let shareSoFar = 1;
  const rows = answered.map(({ id, label, value, share }) => {
    const on = enabled[id];
    if (on) shareSoFar *= share;
    const remaining = Math.max(1, Math.round(quiz.population * shareSoFar));
    const oneIn = shareSoFar > 0 ? Math.max(1, Math.round(1 / shareSoFar)) : quiz.population;
    return {
      id,
      label,
      value,
      remaining,
      oneIn,
      // How much this one answer narrows the crowd, on a log scale so rare and common answers stay comparable.
      selectivity: share > 0 && share < 1 ? Math.log(1 / share) : 0,
      on,
    };
  });
  const maxSelectivity = Math.max(1e-9, ...rows.map((row) => row.selectivity));

  const popLabel =
    quiz.population >= 1e6
      ? `${(quiz.population / 1e6).toFixed(1)} million`
      : quiz.population >= 1e3
        ? `${(quiz.population / 1e3).toFixed(0)},000`
        : `${quiz.population}`;

  return (
    <div class="page-width flex flex-col gap-12 pt-6 md:gap-16 md:pt-16">
      <div class="flex flex-col items-start gap-6">
        <h1 ref={heading} tabIndex={-1} class="max-w-5xl" aria-busy={recomputing}>
          There is a <span class="font-normal font-serif text-lavender-1000 italic">{currentPct}%</span> chance that no
          one else in {country} shares your {onCount === 1 ? "answer" : "answers"}.
        </h1>
        <p class="max-w-3xl text-lead">
          {onCount === 0 ? (
            <>With no answers checked, everyone in {country} is a possible match.</>
          ) : (
            <>
              Our model uses census data to compare your {onCount === 1 ? "answer" : `${onCount} answers`} with those of
              the {popLabel} people in {country}.
            </>
          )}
        </p>
        <button type="button" onClick={reset} class="button">
          Retake the quiz
        </button>
      </div>

      <section>
        <h2>What makes you stand out</h2>
        <div class="sticky top-0 z-10 bg-grey-50 py-3 md:py-4">
          {/* Reserve the lines needed by the longer status so toggling keeps the rows in place. */}
          <div class="grid min-h-[2lh] content-center sm:min-h-0">
            <p class="text-balance text-paragraph" role="status" aria-busy={recomputing}>
              {someOff ? (
                <>
                  With {onCount} {onCount === 1 ? "answer" : "answers"}, your chance of being unique is{" "}
                  <span class="font-serif text-lavender-1000 italic leading-none">{currentPct}%</span>.
                </>
              ) : (
                "Toggle an answer to see how your estimate changes."
              )}
            </p>
            {toggleFailed && (
              <p role="alert" class="mt-1 font-semibold text-sm">
                That change didn’t go through. Try toggling it again.
              </p>
            )}
          </div>
        </div>

        <ul class="divide-y border-y">
          {rows.map((row) => {
            const barWidth = (row.selectivity / maxSelectivity) * 100;
            return (
              <li
                key={row.id}
                class="grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 py-3 sm:gap-x-4 lg:grid-cols-[24px_140px_200px_1fr_140px_200px] lg:gap-y-0 lg:py-2.5"
              >
                <input
                  id={`include-${row.id}`}
                  type="checkbox"
                  checked={row.on}
                  onChange={() => toggle(row.id)}
                  class="col-start-1 row-start-1 size-6 scroll-mt-28 lg:col-start-auto lg:row-start-auto"
                />
                <label
                  for={`include-${row.id}`}
                  class="col-start-2 row-start-1 -my-2 flex min-h-11 cursor-pointer items-center py-2 font-semibold lg:col-start-auto lg:row-start-auto"
                >
                  {row.label}
                </label>
                <span class="wrap-break-word col-start-2 row-start-2 min-w-0 text-sm lg:col-start-auto lg:row-start-auto lg:text-base">
                  {row.value.replaceAll("/", "/\u200B")}
                </span>
                <div
                  class="col-span-2 col-start-2 row-start-3 mt-1 flex items-center gap-3 lg:col-span-1 lg:col-start-auto lg:row-start-auto lg:mt-0"
                  aria-hidden="true"
                >
                  <div class="h-2 flex-1 bg-grey-200">
                    <div
                      class={`h-full ${row.on ? "bg-lavender-800" : "bg-black/25"}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>
                <span class="col-start-3 row-start-1 text-right tabular-nums lg:col-start-auto lg:row-start-auto">
                  {row.on && `${row.remaining < 10 ? "≈" : ""}${fmt(row.remaining)} left`}
                </span>
                <span class="col-start-3 row-start-2 text-right text-sm tabular-nums lg:col-start-auto lg:row-start-auto lg:text-base">
                  {row.on && `1 in ${fmt(row.oneIn)}`}
                </span>
              </li>
            );
          })}
        </ul>
        <p class="mt-4 max-w-3xl text-pretty text-paragraph">
          The longer the bar, the rarer that answer is on its own. On the right, we show cumulative numbers for how many people
          likely match all answers until that row.
        </p>
      </section>

      <div class="callout">
        <p>What does this mean in practice? {resultTakeaway(current, onCount, country, popLabel)}</p>
      </div>

      <div class="grid gap-8 md:grid-cols-2 md:gap-12">
        <section class="flex flex-col items-start gap-4">
          <h2>How the estimate works</h2>
          <p class="max-w-lg text-pretty text-paragraph">
            Rather than treating each answer as independent, our model is built from census data for {country} to account for how everyday details go together, for instance age with marital status or employment. That is why the headline percentage can differ from the step-by-step counts above, which simply multiply each answer's share.
          </p>
        </section>

        <section class="flex flex-col items-start gap-4">
          <h2>Why sampling doesn’t protect you</h2>
          <p class="max-w-lg text-pretty text-paragraph">
            Organisations often argue that releasing only a small sample of a dataset keeps people safe. In our{" "}
            <a href="https://doi.org/10.1038/s41467-019-10933-3">
              <em>Nature Communications</em>
            </a>{" "}
            study, we showed why that fails: if no one else in your country shares your details, a matching record in even a tiny sample can only be yours. Compared to the dozens and hundreds of data points many organisations hold on you, we found that just 15 basic attributes were enough to re-identify 99.98% of Americans for instance.
          </p>
          <a href="/research" class="link-arrow">
            How re-identification works →
          </a>
        </section>
      </div>
    </div>
  );
}
