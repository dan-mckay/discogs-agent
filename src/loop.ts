import Anthropic from "@anthropic-ai/sdk";
import { config } from "dotenv";
import { discogsTools } from "./tools/schemas.js";
import {
  getDiscogsRelease,
  getDiscogsPriceSuggestions,
  searchDiscogsReleases,
  getDiscogsMasterVersions,
} from "./tools/executors.js";
import type {
  GetReleaseInput,
  GetPriceSuggestionsInput,
  SearchReleasesInput,
  GetMasterVersionsInput,
} from "./tools/types.js";

config();

const client = new Anthropic();

const messages: Anthropic.MessageParam[] = [
  {
    role: "user",
    content:
      "I have a vinyl record. Artist is The Wolfe Tones, album title Let the People Sing, Irish pressing on Dolphin Records, catalog number NODATA 1CDX or similar printed on the label — can you identify the exact pressing and tell me what it's worth in VG+ condition?",
  },
];

for (let i = 0; i < 10; i++) {
  const requestParams = {
    model: "claude-sonnet-4-5-20250929",
    max_tokens: 1024,
    messages: messages,
    tools: discogsTools,
    system:
      "An agent to identify from a hazy input of a music release, finds and returns its release version and estimated value on discogs.com. Tools: entry point is 'search_releases' which takes the input and returns a release_id. The next tool is get_master_versions which is the most demanding and returns a list of pressings, each with its own release_id and should only be used when a master relase has too many pressings that need to be narrowed down. You can then search for an exact release document by using get_release and also price suggestions using get_price_suggestions with the release_id. Disambiguation policy: State assumptions and proceed — pick the most likely candidate, explicitly tell the user which one and why, let them correct it. The final answer should contain which release was identified (title/pressing/catalog no.), the release_id used, and the price. The price can be reported as a single VG+ number with a small range across a couple of nearby grades for comparison",
  };

  // console.log(JSON.stringify(requestParams, null, 2));

  const response = await client.messages.create(requestParams);

  // console.log(JSON.stringify(response, null, 2));

  messages.push({ role: "assistant", content: response.content });

  if (response.stop_reason === "end_turn") {
    const finalText = response.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("\n");

    console.log(finalText);

    break;
  }

  if (response.stop_reason === "max_tokens") {
    console.log("you have maxed out your tokens - killing the process");
    break;
  }

  if (response.stop_reason !== "tool_use") break;

  const results = await Promise.all(
    response.content
      .filter((block) => block.type === "tool_use")
      .map(async (block): Promise<Anthropic.Messages.ToolResultBlockParam> => {
        let content: string;
        try {
          switch (block.name) {
            case "get_release":
              content = await getDiscogsRelease(block.input as GetReleaseInput);
              break;
            case "get_price_suggestions":
              content = await getDiscogsPriceSuggestions(
                block.input as GetPriceSuggestionsInput,
              );
              break;
            case "search_releases":
              content = await searchDiscogsReleases(
                block.input as SearchReleasesInput,
              );
              break;
            case "get_master_versions":
              content = await getDiscogsMasterVersions(
                block.input as GetMasterVersionsInput,
              );
              break;
            default:
              throw new Error(`Unknown tool: ${block.name}`);
          }
          return { type: "tool_result", tool_use_id: block.id, content };
        } catch (err) {
          return {
            type: "tool_result",
            tool_use_id: block.id,
            content: err instanceof Error ? err.message : String(err),
            is_error: true,
          };
        }
      }),
  );
  messages.push({ role: "user", content: results });
}
