import { z } from "zod";

// This is used to limit the amount of results from a given call
export const PAGE_CAP = 50;

export const GetReleaseInputSchema = z.object({
  release_id: z.number().int().positive(),
});

export const GetPriceSuggestionsInputSchema = z.object({
  release_id: z.number().int().positive(),
});

export const SearchReleasesInputSchema = z.object({
  query: z.string(),
  type: z.enum(["release", "master"]).optional(),
  page: z.number().int().positive().optional(),
  per_page: z.number().int().positive().max(PAGE_CAP).optional(),
});

export const GetMasterVersionsInputSchema = z.object({
  master_id: z.number().int().positive(),
  country: z.string().optional(),
  format: z.string().optional(),
  page: z.number().int().positive().optional(),
  per_page: z.number().int().positive().max(PAGE_CAP).optional(),
});

export type GetReleaseInput = z.infer<typeof GetReleaseInputSchema>;

export type GetPriceSuggestionsInput = z.infer<
  typeof GetPriceSuggestionsInputSchema
>;

export type SearchReleasesInput = z.infer<typeof SearchReleasesInputSchema>;

export type GetMasterVersionsInput = z.infer<
  typeof GetMasterVersionsInputSchema
>;

export type DiscogsToolInput =
  | GetReleaseInput
  | GetPriceSuggestionsInput
  | SearchReleasesInput
  | GetMasterVersionsInput;
