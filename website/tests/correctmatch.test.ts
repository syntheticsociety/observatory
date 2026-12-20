import { describe, expect, test } from "bun:test";
import { indivUniqueness } from "../src/model/copula";
import { loadMvndst } from "../src/model/mvndst";
import fixture from "./fixtures/correctmatch_reference.json";

const DRAWS = 2000;
const PER_TEST_TIMEOUT_MS = 20_000;

const wasm = await loadMvndst();

describe("CorrectMatch reference parity", () => {
  for (const reference of fixture.cases) {
    test(
      `record ${JSON.stringify(reference.indiv0)} @ n=${reference.n}`,
      () => {
        const { uniqueness, matchProb } = indivUniqueness(wasm, fixture.model, reference.indiv0, reference.n, {
          draws: DRAWS,
          seed: 12345,
        });
        const tolerance = 1e-4 + 0.1 * reference.p_avg;
        expect(Math.abs(matchProb - reference.p_avg)).toBeLessThan(tolerance);
        expect(uniqueness).toBeCloseTo(reference.uniqueness, 2);
      },
      PER_TEST_TIMEOUT_MS,
    );
  }
});
