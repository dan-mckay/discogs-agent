import {
  getRelease,
  getPriceSuggestions,
  searchReleases,
  getMasterVersions,
} from "../discogs/client.js";
import {
  DiscogsRelease,
  DiscogsSearchResponse,
  DiscogsSearchResult,
} from "../discogs/types.js";
import {
  GetReleaseInput,
  GetPriceSuggestionsInput,
  SearchReleasesInput,
  GetMasterVersionsInput,
  PAGE_CAP,
} from "./validation.js";

// Only take the fields from release API object that we need
const trimDiscogsRelease = (raw: DiscogsRelease): DiscogsRelease => ({
  id: raw.id,
  title: raw.title,
  artists: raw.artists,
  year: raw.year,
  country: raw.country,
  released: raw.released,
  labels: raw.labels,
  formats: raw.formats,
  identifiers: raw.identifiers,
  master_id: raw.master_id,
  community: raw.community,
  num_for_sale: raw.num_for_sale,
  lowest_price: raw.lowest_price,
});

const trimDiscogsSearchResult = (
  raw: DiscogsSearchResponse,
): DiscogsSearchResponse => ({
  pagination: raw.pagination,
  results: raw.results.map((result) => ({
    id: result.id,
    type: result.type,
    title: result.title,
    year: result.year,
    country: result.country,
    format: result.format,
    label: result.label,
    catno: result.catno,
    master_id: result.master_id,
  })),
});

export const getDiscogsRelease = async (input: GetReleaseInput) => {
  const rawRelease = await getRelease(input.release_id);
  const release = trimDiscogsRelease(rawRelease);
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

  const rawSearchResult = await searchReleases(inputProps);
  const searchResult = trimDiscogsSearchResult(rawSearchResult);
  return JSON.stringify(searchResult);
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
    masterVersions.pagination.items > PAGE_CAP &&
    !(input.country || input.format)
  ) {
    throw new Error(
      `${masterVersions.pagination.items} found - narrow it down by using country or format input parameters.`,
    );
  }

  return JSON.stringify(masterVersions);
};
