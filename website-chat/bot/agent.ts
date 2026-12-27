import { defineAgent } from "@grok/agent-sdk";

export default defineAgent({
  name: "website-chat",
  description:
    "Chat assistant for Perfect Timing Auto Repair website questions.",
  model: {
    id: "grok-4.7",
    params: [
      { id: "reasoning_effort", value: "high" },
      { id: "fast", value: "true" },
    ],
  },
  // Chat visitors are untrusted. Authored server tools still reach the model.
  tools: [],
});
