import Anthropic from "@anthropic-ai/sdk";

const CONTENT_LIMIT = 2000;

// function to prune the content of any too result content blocks that are
// above the threshold
export const pruneMessages = (
  messages: Anthropic.MessageParam[],
): Anthropic.MessageParam[] => {
  return messages.map((message: Anthropic.MessageParam, i: number) => {
    // Always preserve the latest message, as is
    if (i !== messages.length - 1) {
      // Ignore strings
      if (typeof message.content === "string") return message;
      // Always an array now:
      const prunedContent = message.content.map(
        (block): Anthropic.Messages.ContentBlockParam => {
          if (
            block.type === "tool_result" &&
            block.content?.length &&
            block.content?.length > CONTENT_LIMIT
          ) {
            const pruned = `[pruned: ${block.content.length} chars omitted to reduce context size]`;
            console.log("~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~");
            console.log("tool_use_id", block.tool_use_id);
            console.log("content limit", CONTENT_LIMIT);
            console.log("chars ommited", block.content.length);
            console.log("~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~");
            return {
              ...block,
              content: pruned,
            };
          } else return block;
        },
      );
      return {
        ...message,
        content: prunedContent,
      };
    } else return message;
  });
};
