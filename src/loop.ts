import Anthropic from "@anthropic-ai/sdk";
import { config } from "dotenv";
import { discogsTools } from "./tools/schemas.js";
import {
  getDiscogsRelease,
  getDiscogsPriceSuggestions,
  searchDiscogsReleases,
  getDiscogsMasterVersions,
} from "./tools/executors.js";
import {
  GetReleaseInputSchema,
  GetPriceSuggestionsInputSchema,
  SearchReleasesInputSchema,
  GetMasterVersionsInputSchema,
} from "./tools/validation.js";
import { pruneMessages } from "./context/prune.js";
import { logStep } from "./governance/meter.js";
import { DEFAULT_MODEL } from "./governance/pricing.js";

// Quiet flag gets rid of some spam logs
config({ quiet: true });

const client = new Anthropic();
// How many times the agent loop should run
const MAX_ITERATIONS = 10;
// Tracks name + args signatures of tool calls already made in a session —
// catches the model repeating an identical call instead of trying something new
const seenCalls = new Map<string, string>();
// Used for ID when logging one full run of the loop
const taskId = crypto.randomUUID();

const messages: Anthropic.MessageParam[] = [
  {
    role: "user",
    // content: "Van Morrison, Astral Weeks, US 1968 original",
    content: "Dark Side of the Moon, UK pressing, solid blue triangle",
  },
];

const toolAlreadyCalled = (
  toolUseId: string,
  content: string,
): Anthropic.Messages.ToolResultBlockParam => {
  return {
    type: "tool_result",
    tool_use_id: toolUseId,
    content,
    is_error: false,
  };
};

let i = 0;
for (; i < MAX_ITERATIONS; i++) {
  const prunedMessages = pruneMessages(messages);
  const requestParams = {
    model: DEFAULT_MODEL,
    max_tokens: 1024,
    messages: prunedMessages,
    tools: discogsTools,
    system:
      "An agent to identify from a hazy input of a music release, finds and returns its release version and estimated value on discogs.com. Tools: entry point is 'search_releases' which takes the input and returns a release_id. The next tool is get_master_versions which is the most demanding and returns a list of pressings, each with its own release_id and should only be used when a master relase has too many pressings that need to be narrowed down. You can then search for an exact release document by using get_release and also price suggestions using get_price_suggestions with the release_id. Disambiguation policy: State assumptions and proceed — pick the most likely candidate, explicitly tell the user which one and why, let them correct it. The final answer should contain which release was identified (title/pressing/catalog no.), the release_id used, and the price. The price can be reported as a single VG+ number with a small range across a couple of nearby grades for comparison",
  };

  // console.log(JSON.stringify(requestParams, null, 2));

  const response = await client.messages.create(requestParams);

  logStep({
    taskId,
    step: i,
    model: DEFAULT_MODEL,
    usage: response.usage,
  });

  console.log(JSON.stringify(response.usage));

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
        let signature: string;
        console.log("-----------------------------------");
        console.log(block.name);
        console.log(block.input);
        console.log("-----------------------------------");
        try {
          switch (block.name) {
            case "get_release": {
              const parsed = GetReleaseInputSchema.safeParse(block.input);
              if (!parsed.success) {
                throw new Error(`Invalid input: ${parsed.error.message}`);
              }
              signature = `${block.name}:${JSON.stringify(parsed.data)}`;
              if (seenCalls.has(signature)) {
                return toolAlreadyCalled(
                  block.id,
                  seenCalls.get(signature) as string,
                );
              }
              content = await getDiscogsRelease(parsed.data);
              break;
            }
            case "get_price_suggestions": {
              const parsed = GetPriceSuggestionsInputSchema.safeParse(
                block.input,
              );
              if (!parsed.success) {
                throw new Error(`Invalid input: ${parsed.error.message}`);
              }
              signature = `${block.name}:${JSON.stringify(parsed.data)}`;
              if (seenCalls.has(signature)) {
                return toolAlreadyCalled(
                  block.id,
                  seenCalls.get(signature) as string,
                );
              }
              content = await getDiscogsPriceSuggestions(parsed.data);
              break;
            }
            case "search_releases": {
              const parsed = SearchReleasesInputSchema.safeParse(block.input);
              if (!parsed.success) {
                throw new Error(`Invalid input: ${parsed.error.message}`);
              }
              signature = `${block.name}:${JSON.stringify(parsed.data)}`;
              if (seenCalls.has(signature)) {
                return toolAlreadyCalled(
                  block.id,
                  seenCalls.get(signature) as string,
                );
              }
              content = await searchDiscogsReleases(parsed.data);
              break;
            }
            case "get_master_versions": {
              const parsed = GetMasterVersionsInputSchema.safeParse(
                block.input,
              );
              if (!parsed.success) {
                throw new Error(`Invalid input: ${parsed.error.message}`);
              }
              signature = `${block.name}:${JSON.stringify(parsed.data)}`;
              if (seenCalls.has(signature)) {
                return toolAlreadyCalled(
                  block.id,
                  seenCalls.get(signature) as string,
                );
              }
              content = await getDiscogsMasterVersions(parsed.data);
              break;
            }
            default:
              throw new Error(`Unknown tool: ${block.name}`);
          }
          console.log("-----------------------------------");
          console.log(content.length);
          console.log({ isError: false });
          console.log("-----------------------------------");
          seenCalls.set(signature, content);
          return { type: "tool_result", tool_use_id: block.id, content };
        } catch (err) {
          console.log("-----------------------------------");
          console.log({ isError: true });
          console.log("-----------------------------------");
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

if (i === MAX_ITERATIONS) {
  throw new Error(`Hit max iterations (${MAX_ITERATIONS}) without resolving!`);
}
