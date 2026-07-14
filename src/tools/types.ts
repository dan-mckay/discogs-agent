// Input shapes the executors receive from the model's tool_use blocks.
// Field names match the snake_case schemas in schemas.ts, not the client's
// camelCase params -- executors are what translate between the two.

export interface GetReleaseInput {
  release_id: number;
}

export interface GetPriceSuggestionsInput {
  release_id: number;
}

export interface SearchReleasesInput {
  query: string;
  type?: "release" | "master";
  page?: number;
  per_page?: number;
}

export interface GetMasterVersionsInput {
  master_id: number;
  country?: string;
  format?: string;
  page?: number;
  per_page?: number;
}

export type DiscogsToolInput =
  | GetReleaseInput
  | GetPriceSuggestionsInput
  | SearchReleasesInput
  | GetMasterVersionsInput;
