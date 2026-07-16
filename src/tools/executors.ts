import {
  getRelease,
  getPriceSuggestions,
  searchReleases,
  getMasterVersions,
} from "../discogs/client.js";
import {
  GetReleaseInput,
  GetPriceSuggestionsInput,
  SearchReleasesInput,
  GetMasterVersionsInput,
  MASTER_VERSIONS_PAGE_CAP,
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

  // This will be caught in the agent loop and processed as a tool_result error
  if (
    masterVersions.pagination.items > MASTER_VERSIONS_PAGE_CAP &&
    !(input.country || input.format)
  ) {
    throw new Error(
      `${masterVersions.pagination.items} found - narrow it down by using country or format input parameters.`,
    );
  }

  return JSON.stringify(masterVersions);
};
