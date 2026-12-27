import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { SHOP_TOPICS, shopFactsFor } from "../lib/shop-facts.js";

export default defineTool({
  description:
    "Look up public Perfect Timing Auto Repair facts: contact details, service pages with links, how to request a repair, Order Parts, labor rate and pricing rules, and when to stop driving. Use this before answering any shop question. It holds no street address.",
  inputSchema: z.object({
    topic: z
      .enum(SHOP_TOPICS)
      .optional()
      .describe(
        "contact: phone, email, appointments. services: service pages and links. requests: how to request a repair. parts: Order Parts. pricing: labor rate, markup, offers. safety: when to stop driving. Defaults to all.",
      ),
  }),
  effect: "read",
  async execute({ topic }) {
    return shopFactsFor(topic ?? "all");
  },
});
