import * as z from "zod/mini";

export const countryModelSchema = z.object({
  iso3: z.optional(z.string()),
  name: z.optional(z.string()),
  avail_var: z.array(z.string()),
  pop_num: z.nullable(z.number()),
  corr: z.array(z.array(z.number())),
  marginals: z.record(
    z.string(),
    z.object({ probs: z.array(z.number()), uniqVals: z.array(z.union([z.string(), z.number()])) }),
  ),
});

export type CountryModel = z.infer<typeof countryModelSchema>;
