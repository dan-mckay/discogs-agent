import Anthropic from "@anthropic-ai/sdk";
import { createWriteStream } from "node:fs";
import { getCostInUsd } from "./pricing.js";

const LOG_FILE_PATH = "./receipts/meter-log.ndjson";

const out = createWriteStream(LOG_FILE_PATH, { flags: "a" });

out.on("error", (err) => {
  throw new Error(`Write error: ${LOG_FILE_PATH} - ${err.message}`);
});

type MeterLogParams = {
  taskId: string;
  step: number;
  model: string;
  usage: Anthropic.Usage;
};

export const logStep = (params: MeterLogParams): void => {
  const cost = getCostInUsd(params.usage, params.model);
  const loggingData = {
    timestamp: new Date().toISOString(),
    task_id: params.taskId,
    step: params.step,
    model: params.model,
    input_tokens: params.usage.input_tokens,
    output_tokens: params.usage.output_tokens,
    cache_creation_input_tokens: params.usage.cache_creation_input_tokens,
    cache_read_input_tokens: params.usage.cache_read_input_tokens,
    cost_usd: cost,
  };
  const line = JSON.stringify(loggingData) + "\n";
  out.write(line);
};
