import type { UniquenessClient } from "../workers/uniquenessClient";
import { type answeredSteps, crowdRemaining, modelInputs, type Quiz } from "./quiz";

export const DRAWS = 30;
export const SEED = 42;
export type Selection = Record<string, boolean>;
const logProb = (p: number) => Math.log(p || Number.MIN_VALUE);

// Later answers may still be present when editing an earlier step.
export const throughStep = (quiz: Quiz, index: number, enabled: Selection = {}): Selection =>
  Object.fromEntries(quiz.steps.map(({ id }, i) => [id, i <= index && enabled[id] !== false]));

export const computeFor = (
  client: UniquenessClient,
  quiz: Quiz,
  answers: Record<string, string>,
  enabled: Selection,
) => {
  const { indices, scales } = modelInputs(quiz, answers, enabled);
  return client.compute(indices, scales, DRAWS, SEED);
};

export const computeBreakdown = async (
  client: UniquenessClient,
  quiz: Quiz,
  answers: Record<string, string>,
  answered: ReturnType<typeof answeredSteps>,
  enabled: Selection,
  isCurrent: () => boolean,
) => {
  const compute = (selection: Selection) => computeFor(client, quiz, answers, selection);
  const full = await compute(enabled);
  const last = answered.findLast(({ id }) => enabled[id] !== false);
  const rows = [];
  let matchProb = 1;
  for (const answer of answered) {
    if (!isCurrent()) return;
    const { id, stepIndex } = answer;
    const on = enabled[id] !== false;
    // Compare the same set of other answers with and without this detail.
    const alternate = await compute({ ...enabled, [id]: !on });
    const difference = logProb(alternate.matchProb) - logProb(full.matchProb);

    if (!isCurrent()) return;
    if (on) {
      const cumulative = answer === last ? full : await compute(throughStep(quiz, stepIndex, enabled));
      matchProb = cumulative.matchProb;
    }
    rows.push({
      ...answer,
      selectivity: Math.max(0, on ? difference : -difference),
      remaining: crowdRemaining(quiz.population, matchProb),
      oneIn: matchProb > 0 ? Math.max(1, Math.round(1 / matchProb)) : quiz.population,
    });
  }
  return { value: full.uniqueness, enabled, rows };
};
