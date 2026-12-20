import { type CountryModel, countryModelSchema } from "../model/country";
import { countries } from "./country_models/countries.json";

// Only download the model for the country someone picked.
const MODEL_URLS = import.meta.glob<string>("./country_models/[A-Z][A-Z][A-Z].json", {
  eager: true,
  import: "default",
  query: "?url&no-inline",
});
const modelUrl = (iso3: string) => MODEL_URLS[`./country_models/${iso3}.json`];

export const availableCountries = [...countries].sort((a, b) => a.name.localeCompare(b.name));

const cache = new Map<string, Promise<CountryModel>>();

export const loadCountryModel = (iso3: string): Promise<CountryModel> => {
  const key = iso3.toUpperCase();
  const url = modelUrl(key);
  if (!url) return Promise.reject(new Error(`No model available for country "${iso3}"`));

  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const request = fetch(url)
    .then(async (response) => {
      if (!response.ok) throw new Error(`Could not load the ${key} country model`);
      return countryModelSchema.parse(await response.json());
    })
    .catch((error) => {
      cache.delete(key);
      throw error;
    });
  cache.set(key, request);
  return request;
};

export const hasCountryModel = (iso3: string): boolean => !!modelUrl(iso3.toUpperCase());

export const DEFAULT_COUNTRY = "GBR";
