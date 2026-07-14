// Discogs REST client: auth and request plumbing for the 4 endpoints the
// identification/appraisal tools need. Response shapes live in types.ts.
// This is plain HTTP plumbing, not an agent tool — no Anthropic types here.

import type {
  DiscogsMasterVersionsResponse,
  DiscogsPriceSuggestions,
  DiscogsRelease,
  DiscogsSearchResponse,
  MasterVersionsParams,
  SearchReleasesParams,
} from "./types.js";

const BASE_URL = "https://api.discogs.com";

export class DiscogsApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly path: string,
    public readonly body: string,
  ) {
    super(`Discogs API ${status} on ${path}: ${body}`);
    this.name = "DiscogsApiError";
  }
}

function authHeaders(): Record<string, string> {
  const token = process.env.DISCOGS_TOKEN;
  const userAgent = process.env.DISCOGS_USER_AGENT;

  if (!token) throw new Error("DISCOGS_TOKEN is not set");
  if (!userAgent) throw new Error("DISCOGS_USER_AGENT is not set");

  return {
    Authorization: `Discogs token=${token}`,
    "User-Agent": userAgent,
  };
}

async function discogsGet<T>(
  path: string,
  query?: Record<string, string | number | undefined>,
): Promise<T> {
  const url = new URL(BASE_URL + path);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  const response = await fetch(url, { headers: authHeaders() });

  if (!response.ok) {
    const body = await response.text();
    throw new DiscogsApiError(response.status, path, body);
  }

  return (await response.json()) as T;
}

export function searchReleases({
  query,
  type = "release",
  page,
  perPage,
}: SearchReleasesParams): Promise<DiscogsSearchResponse> {
  return discogsGet<DiscogsSearchResponse>("/database/search", {
    q: query,
    type,
    page,
    per_page: perPage,
  });
}

export function getRelease(releaseId: number): Promise<DiscogsRelease> {
  return discogsGet<DiscogsRelease>(`/releases/${releaseId}`);
}

export function getMasterVersions({
  masterId,
  page,
  perPage,
  country,
  format,
}: MasterVersionsParams): Promise<DiscogsMasterVersionsResponse> {
  return discogsGet<DiscogsMasterVersionsResponse>(
    `/masters/${masterId}/versions`,
    {
      page,
      per_page: perPage,
      country,
      format,
    },
  );
}

export function getPriceSuggestions(
  releaseId: number,
): Promise<DiscogsPriceSuggestions> {
  return discogsGet<DiscogsPriceSuggestions>(
    `/marketplace/price_suggestions/${releaseId}`,
  );
}
