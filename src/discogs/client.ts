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

  //  Allow max 5 retries
  for (let i = 0; i < 5; i++) {
    const response = await fetch(url, { headers: authHeaders() });

    if (response.ok) {
      return (await response.json()) as T;
    }

    // Handle error not related to rate limit
    if (response.status !== 429) {
      const body = await response.text();
      throw new DiscogsApiError(response.status, path, body);
    }

    const retryAfter = response.headers.get("Retry-After");
    const delayMs = retryAfter
      ? // either get the retry value from the headers per the http spec
        Number(retryAfter) * 1000
      : // or set delay to secs and double on each iteration and add jitter so
        // calls to different endponts don't retry at the exact same instant
        2 ** i * 1000 + Math.random() * 1000; // 1s, 2s, 4s, 8s, 16s + jitter

    console.error(
      `[discogs] 429 on ${path}, retry ${i + 1}/5, waiting ${Math.round(delayMs)}ms`,
    );

    //  Sleep for the delay
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  throw new DiscogsApiError(429, path, "exhausted retries");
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
