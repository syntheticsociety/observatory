import { readFileSync } from "node:fs";
import { countryModelSchema } from "../../src/model/country";

export const loadModel = (iso3: string) => {
  const file = new URL(`../../src/data/country_models/${iso3}.json`, import.meta.url);
  return countryModelSchema.parse(JSON.parse(readFileSync(file, "utf8")));
};

export const GBR = loadModel("GBR");
