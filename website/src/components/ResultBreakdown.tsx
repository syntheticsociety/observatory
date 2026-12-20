import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { computeBreakdown, type Selection } from "../data/estimates";
import { answeredSteps, type Quiz } from "../data/quiz";
import { reset } from "../lib/store";
import { useUniquenessClient } from "../workers/uniquenessClient";

const LOADING_MESSAGE_DELAY = 600; // Small debounce to avoid a flash of text if the model loads quickly
const countriesWithArticle = new Set(["DOM", "GBR", "NLD", "PHL", "RUS", "USA"]);
const fmt = (n: number) => n.toLocaleString("en-US");
const pct = (value: number) => {
  if (value >= 0.1) return (value * 100).toFixed(1);
  if (value >= 0.0001) return (value * 100).toFixed(2);
  return value > 0 ? "<0.01" : "0";
};

type Estimate = Awaited<ReturnType<typeof computeBreakdown>>;

const focusHeading = (heading: HTMLHeadingElement | null) => heading?.focus();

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
  const [estimate, setEstimate] = useState<Estimate | "loading" | "error">();
  const [pending, setPending] = useState<Selection>();
  const [toggleFailed, setToggleFailed] = useState(false);
  const ready = useUniquenessClient(answered.length ? quiz : null);
  const latestRequest = useRef(0);

  const update = useCallback(
    async (selection?: Selection) => {
      const token = ++latestRequest.current;
      const isCurrent = () => token === latestRequest.current;
      const timer = selection ? undefined : setTimeout(() => setEstimate("loading"), LOADING_MESSAGE_DELAY);
      setPending(selection);
      setToggleFailed(false);
      try {
        const worker = await ready.current;
        if (!worker || !isCurrent()) return;
        const enabled = selection ?? Object.fromEntries(answered.map(({ id }) => [id, true]));
        const result = await computeBreakdown(worker, quiz, answers, answered, enabled, isCurrent);
        if (isCurrent()) setEstimate(result);
      } catch {
        if (!isCurrent()) return;
        if (selection) setToggleFailed(true);
        else setEstimate("error");
      } finally {
        clearTimeout(timer);
        if (isCurrent()) setPending(undefined);
      }
    },
    [ready, quiz, answers, answered],
  );

  useEffect(() => {
    if (answered.length) void update();
    return () => {
      latestRequest.current++;
    };
  }, [answered, update]);

  if (!answered.length) {
    return (
      <div class="flex flex-col items-start gap-6 pt-6 page-width md:pt-16">
        <h1 ref={focusHeading} tabIndex={-1}>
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

  if (!estimate) return null;
  if (typeof estimate === "string") {
    const failed = estimate === "error";
    return (
      <div class="flex flex-col items-start gap-6 pt-6 page-width md:pt-16" role={failed ? "alert" : "status"}>
        <h1>{failed ? "We couldn’t calculate your result." : "Estimating your uniqueness…"}</h1>
        <p class="text-paragraph">
          {failed ? "Please retake the quiz and try again." : `Loading the ${quiz.countryName} census model.`}
        </p>
        {failed && (
          <button type="button" onClick={reset} class="button">
            Retake the quiz
          </button>
        )}
      </div>
    );
  }

  // Keep the last successful estimate and its selection together while toggles are in flight.
  const enabled = pending ?? estimate.enabled;
  const recomputing = !!pending;
  const { value: current, rows } = estimate;
  const toggle = (id: string) => void update({ ...enabled, [id]: !enabled[id] });
  const currentPct = pct(current);
  const onCount = answered.filter(({ id }) => estimate.enabled[id]).length;
  const someOff = onCount < answered.length;
  const country = countriesWithArticle.has(quiz.iso3) ? `the ${quiz.countryName}` : quiz.countryName;

  const maxSelectivity = Math.max(1e-9, ...rows.map((row) => row.selectivity));

  const popLabel =
    quiz.population >= 1e6
      ? `${(quiz.population / 1e6).toFixed(1)} million`
      : quiz.population >= 1e3
        ? `${(quiz.population / 1e3).toFixed(0)},000`
        : `${quiz.population}`;

  return (
    <div class="flex flex-col gap-12 pt-6 page-width md:gap-16 md:pt-16">
      <div class="flex flex-col items-start gap-6">
        <h1 ref={focusHeading} tabIndex={-1} class="max-w-5xl" aria-busy={recomputing}>
          There is a <span class="font-serif font-normal text-lavender-1000 italic">{currentPct}%</span> chance that no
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
                  <span class="font-serif leading-none text-lavender-1000 italic">{currentPct}%</span>.
                </>
              ) : (
                "Toggle an answer to see how your estimate changes."
              )}
            </p>
            {toggleFailed && (
              <p role="alert" class="mt-1 text-sm font-semibold">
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
                  checked={enabled[row.id]}
                  onChange={() => toggle(row.id)}
                  class="col-start-1 row-start-1 size-6 scroll-mt-28 lg:col-start-auto lg:row-start-auto"
                />
                <label
                  for={`include-${row.id}`}
                  class="col-start-2 row-start-1 -my-2 flex min-h-11 cursor-pointer items-center py-2 font-semibold lg:col-start-auto lg:row-start-auto"
                >
                  {row.label}
                </label>
                <span class="col-start-2 row-start-2 min-w-0 text-sm wrap-break-word lg:col-start-auto lg:row-start-auto lg:text-base">
                  {row.value.replaceAll("/", "/\u200B")}
                </span>
                <div
                  class="col-span-2 col-start-2 row-start-3 mt-1 flex items-center gap-3 lg:col-span-1 lg:col-start-auto lg:row-start-auto lg:mt-0"
                  aria-hidden="true"
                >
                  <div class="h-2 flex-1 bg-grey-200">
                    <div
                      class={`h-full ${enabled[row.id] ? "bg-lavender-800" : "bg-black/25"}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>
                <span class="col-start-3 row-start-1 text-right tabular-nums lg:col-start-auto lg:row-start-auto">
                  {estimate.enabled[row.id] && `${row.remaining < 10 ? "≈" : ""}${fmt(row.remaining)} left`}
                </span>
                <span class="col-start-3 row-start-2 text-right text-sm tabular-nums lg:col-start-auto lg:row-start-auto lg:text-base">
                  {estimate.enabled[row.id] && `1 in ${fmt(row.oneIn)}`}
                </span>
              </li>
            );
          })}
        </ul>
        <p class="mt-4 max-w-3xl text-pretty text-paragraph">
          The longer the bar, the rarer that answer is on its own. On the right, we show cumulative numbers for how many
          people likely match all answers until that row.
        </p>
      </section>

      <div class="callout">
        <p>What does this mean in practice? {resultTakeaway(current, onCount, country, popLabel)}</p>
      </div>

      <div class="grid gap-8 md:grid-cols-2 md:gap-12">
        <section class="flex flex-col items-start gap-4">
          <h2>How the estimate works</h2>
          <p class="max-w-lg text-pretty text-paragraph">
            Rather than treating each answer as independent, our model is built from census data for {country} to
            account for how everyday details go together, for instance age with marital status or employment.
          </p>
        </section>

        <section class="flex flex-col items-start gap-4">
          <h2>Why sampling doesn’t protect you</h2>
          <p class="max-w-lg text-pretty text-paragraph">
            Organisations often argue that releasing only a small sample of a dataset keeps people safe. In our{" "}
            <a href="https://doi.org/10.1038/s41467-019-10933-3">
              <em>Nature Communications</em>
            </a>{" "}
            study, we showed why that fails: if no one else in your country shares your details, a matching record in
            even a tiny sample can only be yours. Compared to the dozens and hundreds of data points many organisations
            hold on you, we found that just 15 basic attributes were enough to re-identify 99.98% of Americans for
            instance.
          </p>
          <a href="/research" class="link-arrow">
            How re-identification works →
          </a>
        </section>
      </div>
    </div>
  );
}
