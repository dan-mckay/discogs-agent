import {
  getRelease,
  getPriceSuggestions,
  searchReleases,
  getMasterVersions,
} from "../discogs/client.js";
import type {
  GetReleaseInput,
  GetPriceSuggestionsInput,
  SearchReleasesInput,
  GetMasterVersionsInput,
} from "./validation.js";

export const getDiscogsRelease = async (input: GetReleaseInput) => {
  const release = await getRelease(input.release_id);
  return JSON.stringify(release);
};

export const getDiscogsPriceSuggestions = async (
  input: GetPriceSuggestionsInput,
) => {
  const priceInfo = await getPriceSuggestions(input.release_id);
  return JSON.stringify(priceInfo);
};

export const searchDiscogsReleases = async (input: SearchReleasesInput) => {
  const inputProps = {
    ...input,
    perPage: input.per_page,
  };

  const release = await searchReleases(inputProps);
  return JSON.stringify(release);
};

export const getDiscogsMasterVersions = async (
  input: GetMasterVersionsInput,
) => {
  const inputProps = {
    ...input,
    masterId: input.master_id,
    perPage: input.per_page,
  };

  const masterVersions = await getMasterVersions(inputProps);
  return JSON.stringify(masterVersions);
};
