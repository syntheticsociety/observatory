import type { CountryModel } from "../model/country";
import { countries } from "./country_models/countries.json";
import { buildQuiz } from "./quiz";

// Astro runs this at build time. The picker doesn't need to download any country models.
const models = import.meta.glob<CountryModel>("./country_models/[A-Z][A-Z][A-Z].json", {
  eager: true,
  import: "default",
});

export const countryStats = Object.fromEntries(
  countries.map(({ iso3 }) => {
    const { population, steps } = buildQuiz(models[`./country_models/${iso3}.json`], iso3);
    return [iso3, { population, total: 1 + steps.length }];
  }),
);
