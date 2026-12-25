import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { shopFactsFor, type ShopTopic } from "../lib/shop-facts.js";

const topics = ["contact", "services", "requests", "all"] as const;

export default defineTool({
  description:
    "Look up public Perfect Timing Auto Repair facts: phone, email, website, services, and how to request a repair. Use this before answering contact, hours, or service questions. Never invent a street address.",
  inputSchema: z.object({
    topic: z
      .enum(topics)
      .optional()
      .describe("Which public facts to return. Defaults to all."),
  }),
  effect: "read",
  async execute({ topic }) {
    const selected: ShopTopic = topic ?? "all";
    return shopFactsFor(selected);
  },
});
