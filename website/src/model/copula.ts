import type { CountryModel } from "./country";
import { callMvndst, type MvndstModule } from "./mvndst";
import { mulberry32, normInv } from "./stats";

/**
 * Chance that one person drawn at random from the population has the same
 * answers as `record` (one value index per attribute).
 */
export const probOfMatch = (
  wasm: MvndstModule,
  model: CountryModel,
  record: number[],
  opts: { draws?: number; seed?: number; scales?: number[] } = {},
): number => {
  const { draws = 50, seed = 1, scales } = opts;
  const attributeCount = record.length;
  const widths = new Array<number>(attributeCount);
  let independentShare = 1;
  for (let i = 0; i < attributeCount; i++) {
    const scale = scales?.[i] ?? 1;
    if (Number.isNaN(record[i])) {
      // Month or day without year of birth still narrows the match
      independentShare *= scale;
      widths[i] = 0;
    } else {
      widths[i] = model.marginals[model.avail_var[i]].probs[record[i]] * scale;
    }
  }
  const random = mulberry32(seed);
  let sum = 0;
  // The copula is continuous, so each answer covers a slice as wide as its
  // share of the population. Where that slice sits is arbitrary, so we average
  // over random placements instead of picking one.
  for (let draw = 0; draw < draws; draw++) {
    const lower = new Array<number>(attributeCount);
    const upper = new Array<number>(attributeCount);
    for (let j = 0; j < attributeCount; j++) {
      const start = random() * (1 - widths[j]);
      if (Number.isNaN(record[j])) {
        lower[j] = -Infinity;
        upper[j] = Infinity;
      } else {
        lower[j] = normInv(start);
        upper[j] = normInv(start + widths[j]);
      }
    }
    sum += callMvndst(wasm, lower, upper, model.corr);
  }
  return (sum / draws) * independentShare;
};

/** Chance that nobody else among `population` people has the same answers. */
export const indivUniqueness = (
  wasm: MvndstModule,
  model: CountryModel,
  record: number[],
  population: number,
  opts?: { draws?: number; seed?: number; scales?: number[] },
): { uniqueness: number; matchProb: number } => {
  const matchProb = probOfMatch(wasm, model, record, opts);
  return { uniqueness: (1 - matchProb) ** (population - 1), matchProb };
};
