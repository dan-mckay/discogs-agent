import Anthropic from "@anthropic-ai/sdk";

export const getRelease: Anthropic.Tool = {
  name: "get_release",
  description:
    "Return a Discogs release's full pressing-level data (tracklist, formats, labels, identifiers) for a given release_id, obtained from search results or a master version listing.",
  input_schema: {
    type: "object",
    properties: {
      release_id: {
        type: "integer",
        description:
          "The release_id from search results or a master version listing",
      },
    },
    required: ["release_id"],
  },
};

export const getPriceSuggestions: Anthropic.Tool = {
  name: "get_price_suggestions",
  description:
    "Return suggested prices per condition grade (Mint, VG+, etc.) for a confirmed release_id - the appraisal step, called once identification is settled, not during disambiguation",
  input_schema: {
    type: "object",
    properties: {
      release_id: {
        type: "integer",
        description:
          "The release_id from search results or a master version listing",
      },
    },
    required: ["release_id"],
  },
};

export const searchReleases: Anthropic.Tool = {
  name: "search_releases",
  description:
    "Sends a messy description as a free-text query (Discogs's search does reasonable fuzzy matching). Returns a list of candidate releases — and each result already has an id field. The entry point.",
  input_schema: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description:
          "The input to search for a release, pack in whatever identifying details available - artist, title, distinguishing pressing details etc.",
      },
      type: {
        type: "string",
        enum: ["release", "master"],
        description:
          "filters results to 'release' (specific pressings) or 'master' (grouped album,pressing-agnostic)",
      },
      page: { type: "integer", description: "paginated results page" },
      per_page: { type: "integer", description: "results per page" },
    },
    required: ["query"],
  },
};

// 4. get_master_versions — most demanding: required master_id plus several optional
//    narrowing filters the model should reach for only when a master has too many pressings.
//    input: { master_id: integer, country?: string, format?: string, page?: integer per_page?: integer }
export const getMasterVersions: Anthropic.Tool = {
  name: "get_master_versions",
  description:
    "Returns a list of pressings, each with its own release_id. Can be narrowed down by country or format parameters. The most demanding call. Only reach for this when a master has too many pressings",
  input_schema: {
    type: "object",
    properties: {
      master_id: {
        type: "integer",
        description:
          "comes from a search result's master_id field, or a release's own master_id (via get_release)",
      },
      country: {
        type: "string",
        description: "The country of the release.",
      },
      format: {
        type: "string",
        description: "The format of the release - CD, Album, Cassette etc.",
      },
      page: { type: "integer", description: "paginated results page" },
      per_page: { type: "integer", description: "results per page" },
    },
    required: ["master_id"],
  },
};
