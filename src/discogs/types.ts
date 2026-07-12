// Response types for the Discogs endpoints used by the identification/
// appraisal tools. Typed to only the fields those tools use, not the full
// Discogs API surface.

// ---- database/search ----

export interface DiscogsSearchResult {
  id: number;
  type: "release" | "master" | "artist" | "label";
  title: string;
  year?: string;
  country?: string;
  format?: string[];
  label?: string[];
  catno?: string;
  barcode?: string[];
  genre?: string[];
  style?: string[];
  master_id?: number;
  resource_url: string;
}

export interface DiscogsSearchResponse {
  pagination: {
    page: number;
    pages: number;
    per_page: number;
    items: number;
  };
  results: DiscogsSearchResult[];
}

export interface SearchReleasesParams {
  query: string;
  type?: "release" | "master";
  page?: number;
  perPage?: number;
}

// ---- releases/{id} ----

export interface DiscogsRelease {
  id: number;
  title: string;
  artists: { name: string; id: number }[];
  year?: number;
  country?: string;
  released?: string;
  genres?: string[];
  styles?: string[];
  labels: { name: string; catno: string }[];
  formats: {
    name: string;
    qty: string;
    descriptions?: string[];
    text?: string;
  }[];
  identifiers?: { type: string; value: string; description?: string }[];
  notes?: string;
  master_id?: number;
  community?: { have: number; want: number };
  tracklist: { position: string; title: string; duration?: string }[];
}

// ---- masters/{id}/versions ----

export interface DiscogsMasterVersion {
  id: number; // this is a release id
  title: string;
  major_formats: string[];
  format: string;
  label: string;
  catno: string;
  released?: string;
  country?: string;
}

export interface DiscogsMasterVersionsResponse {
  pagination: {
    page: number;
    pages: number;
    per_page: number;
    items: number;
  };
  versions: DiscogsMasterVersion[];
}

export interface MasterVersionsParams {
  masterId: number;
  page?: number;
  perPage?: number;
  country?: string;
  format?: string;
}

// ---- marketplace/price_suggestions/{release_id} ----

export interface DiscogsPriceSuggestion {
  currency: string;
  value: number;
}

// Keyed by condition grade, e.g. "Mint (M)", "Near Mint (NM or M-)", "Very Good Plus (VG+)".
export type DiscogsPriceSuggestions = Record<string, DiscogsPriceSuggestion>;
