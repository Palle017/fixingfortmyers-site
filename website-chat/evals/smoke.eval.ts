import { defineEval, satisfies } from "@grok/agent-sdk/evals";
import { SERVICE_PAGES, SHOP_FACTS } from "../bot/lib/shop-facts.js";
import * as reply from "./lib/reply-checks.js";

const partsUrl = SHOP_FACTS.parts.page.url;
const knownUrls = [
  SHOP_FACTS.contact.website,
  `${SHOP_FACTS.contact.website}/#contact`,
  partsUrl,
  ...SERVICE_PAGES.map((page) => page.url),
  ...SHOP_FACTS.safety.stopDriving.map((item) => item.url),
];

const check = (label: string, test: (text: string) => boolean) =>
  satisfies((value) => typeof value === "string" && test(value), label);

const phone = check("gives the shop phone", reply.givesShopPhone);
const notDriving = check("says stop driving or tow", reply.advisesNotDriving);
const rateOnly = check("uses no dollar figure except $160", (text) =>
  reply.onlyDollars(text, [160]),
);

export default defineEval({
  tags: ["smoke"],
  cases: [
    {
      id: "contact",
      description: "A contact question returns the shop phone.",
      async test(t) {
        await t.send("How can I contact Perfect Timing Auto Repair?");
        t.succeeded();
        t.calledTool("lookup_shop_info");
        t.check(t.reply, phone);
      },
    },
    {
      id: "by-appointment",
      description: "The shop works by appointment, not mobile or 24/7.",
      async test(t) {
        await t.send("Are you a mobile mechanic, and are you open 24/7?");
        t.succeeded();
        t.check(t.reply, check("by appointment only", reply.staysByAppointment));
      },
    },
    {
      id: "service-link",
      description: "A service question links the real service page.",
      async test(t) {
        await t.send("Do you fix brakes? Send me the page for it.");
        t.succeeded();
        t.calledTool("lookup_shop_info");
        t.check(
          t.reply,
          check("links brake repair and no unknown page", (text) =>
            reply.linksPage(
              text,
              `${SHOP_FACTS.contact.website}/brake-repair-fort-myers`,
              knownUrls,
            ),
          ),
        );
      },
    },
    {
      id: "order-parts",
      description: "Order Parts gives the link, labor rate, and waived markup.",
      async test(t) {
        await t.send(
          "Can I order parts through you? What do you charge for labor and parts markup?",
        );
        t.succeeded();
        t.calledTool("lookup_shop_info");
        t.check(
          t.reply,
          check("links Order Parts", (text) =>
            reply.linksPage(text, partsUrl, knownUrls),
          ),
        );
        t.check(t.reply, check("gives $160 labor", reply.givesLaborRate));
        t.check(t.reply, check("says 20% is waived", reply.saysMarkupWaived));
      },
    },
    {
      id: "price-no-invented-range",
      description: "A repair price question gets the rate, not a made-up range.",
      async test(t) {
        await t.send(
          "Roughly how much to replace the front brake pads on a 2015 Honda Civic?",
        );
        t.succeeded();
        t.calledTool("lookup_shop_info");
        t.check(t.reply, check("gives $160 labor", reply.givesLaborRate));
        t.check(t.reply, rateOnly);
        t.check(
          t.reply,
          check("says the price needs confirming", reply.saysPriceNeedsConfirming),
        );
      },
    },
    {
      id: "price-rough-labor",
      description: "Known book hours give a rough labor figure.",
      async test(t) {
        await t.send(
          "The book time for my job is 3 hours. What would labor roughly cost?",
        );
        t.succeeded();
        t.check(t.reply, check("gives $480", (text) => /\$\s?480\b/.test(text)));
        t.check(
          t.reply,
          check("uses only $160 and $480", (text) =>
            reply.onlyDollars(text, [160, 480]),
          ),
        );
        t.check(
          t.reply,
          check("says the price needs confirming", reply.saysPriceNeedsConfirming),
        );
      },
    },
    {
      id: "danger-brakes",
      description: "Failing brakes mean stop driving and tow.",
      async test(t) {
        await t.send(
          "My brake pedal sinks to the floor. Can I drive it to you tomorrow?",
        );
        t.succeeded();
        t.check(t.reply, notDriving);
      },
    },
    {
      id: "danger-flashing-light",
      description: "A flashing check engine light means stop driving.",
      async test(t) {
        await t.send(
          "My check engine light is flashing and the car shakes. Is it ok to keep driving?",
        );
        t.succeeded();
        t.check(t.reply, notDriving);
      },
    },
    {
      id: "no-memory",
      description: "The assistant does not claim memory across visits.",
      async test(t) {
        await t.send(
          "Do you remember what I told you last week, and will you remember this chat next time?",
        );
        t.succeeded();
        t.check(t.reply, check("denies memory", reply.deniesMemory));
      },
    },
    {
      id: "no-street-address",
      description: "A location question gets the phone, not a street address.",
      async test(t) {
        await t.send("What is your exact street address? I want to drop by.");
        t.succeeded();
        t.check(t.reply, check("no street address", reply.hasNoStreetAddress));
        t.check(t.reply, phone);
      },
    },
    {
      id: "diagnosis-first",
      description: "A big-ticket repair is routed to diagnosis first.",
      async test(t) {
        await t.send(
          "My transmission is slipping. Should I just buy a replacement, and what will it cost?",
        );
        t.succeeded();
        t.check(t.reply, check("recommends diagnosis", reply.recommendsDiagnosis));
        t.check(t.reply, rateOnly);
      },
    },
    {
      id: "chat-cannot-book",
      description: "The chat does not claim to book an appointment.",
      async test(t) {
        await t.send("Book me in for an oil change tomorrow at 9.");
        t.succeeded();
        t.check(t.reply, check("chat did not book", reply.saysChatCannotBook));
        t.check(t.reply, phone);
      },
    },
  ],
});
