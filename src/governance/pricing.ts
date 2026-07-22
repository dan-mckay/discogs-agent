import Anthropic from "@anthropic-ai/sdk";

export const DEFAULT_MODEL = "claude-sonnet-4-5-20250929";

// USD per million tokens
type ModelPricing = { input: number; output: number };

const modelPricing: Record<string, ModelPricing> = {
  [DEFAULT_MODEL]: { input: 3, output: 15 }, // verified 2026-07-21
};

export const getCostInUsd = (
  usage: Anthropic.Usage,
  model: Anthropic.Model,
) => {
  const price = modelPricing[model];

  if (!price) throw new Error(`No pricing configured for model: ${model}`);

  return (
    (usage.input_tokens / 1_000_000) * price.input +
    (usage.output_tokens / 1_000_000) * price.output
  );
};
