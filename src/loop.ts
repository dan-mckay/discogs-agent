import Anthropic from "@anthropic-ai/sdk";
import { config } from "dotenv";

config();

const client = new Anthropic();

interface CalculatorInput {
  operation: "add" | "subtract" | "multiply" | "divide";
  a: number;
  b: number;
}

const calculatorTool: Anthropic.Tool = {
  name: "calculator",
  description: "Perform a basic arithmetic operation on two numbers.",
  input_schema: {
    type: "object",
    properties: {
      operation: {
        type: "string",
        enum: ["add", "subtract", "multiply", "divide"],
        description: "The arithmetic operation to perform",
      },
      a: { type: "number", description: "First operand" },
      b: { type: "number", description: "Second operand" },
    },
    required: ["operation", "a", "b"],
  },
};

const useCalculator = (input: CalculatorInput): string => {
  const { operation, a, b } = input;
  let result: number;

  switch (operation) {
    case "add":
      result = a + b;
      break;
    case "subtract":
      result = a - b;
      break;
    case "multiply":
      result = a * b;
      break;
    case "divide":
      result = a / b;
      break;
  }

  return result.toString();
};

const messages: Anthropic.MessageParam[] = [
  {
    role: "user",
    content: "What is 47 times 12, then add 8?",
  },
];

for (let i = 0; i < 10; i++) {
  const requestParams = {
    model: "claude-sonnet-4-5-20250929",
    max_tokens: 1024,
    messages: messages,
    tools: [calculatorTool],
  };

  console.log(JSON.stringify(requestParams, null, 2));

  const response = await client.messages.create(requestParams);

  console.log(JSON.stringify(response, null, 2));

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
      .map(
        (block): Anthropic.ToolResultBlockParam => ({
          type: "tool_result",
          tool_use_id: block.id,
          content: useCalculator(block.input as CalculatorInput),
        }),
      ),
  );
  messages.push({ role: "user", content: results });
}
