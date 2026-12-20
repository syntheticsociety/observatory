import * as Comlink from "comlink";
import { indivUniqueness } from "../model/copula";
import type { CountryModel } from "../model/country";
import { loadMvndst, type MvndstModule } from "../model/mvndst";

type Loaded = { wasm: MvndstModule; model: CountryModel; population: number };

// Held as a promise so a compute arriving while init is still loading the
// WebAssembly module waits for it instead of failing.
let loaded: Promise<Loaded> | null = null;

const api = {
  async init(model: CountryModel, population: number): Promise<void> {
    loaded = loadMvndst().then((wasm) => ({ wasm, model, population }));
    await loaded;
  },

  async compute(record: number[], scales: number[], draws: number, seed: number): Promise<number> {
    if (!loaded) throw new Error("uniqueness worker used before init");
    const { wasm, model, population } = await loaded;
    return indivUniqueness(wasm, model, record, population, { draws, seed, scales }).uniqueness;
  },
};

export type UniquenessApi = typeof api;

Comlink.expose(api);
