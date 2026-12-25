import { defineEval, includes } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["smoke"],
  description: "A contact question uses lookup_shop_info and returns the shop phone.",
  async test(t) {
    await t.send("How can I contact Perfect Timing Auto Repair?");
    t.succeeded();
    t.calledTool("lookup_shop_info");
    t.check(t.reply, includes(/239.?397.?2048/));
  },
});
