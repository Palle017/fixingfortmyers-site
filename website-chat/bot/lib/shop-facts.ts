/**
 * Public shop facts for the website chat assistant. No street address.
 *
 * Every fact here is copied from the published site. tools/website-chat.test.mjs
 * compares this file with those pages, so change the page and this file together.
 * Keep this file free of imports: that test loads it under plain Node.
 */
export const SHOP_TOPICS = [
  "contact",
  "services",
  "requests",
  "parts",
  "pricing",
  "safety",
  "all",
] as const;

export type ShopTopic = (typeof SHOP_TOPICS)[number];

export type ServicePage = {
  name: string;
  path: string;
  url: string;
};

const SITE = "https://fixingfortmyers.com";

const page = (name: string, path: string): ServicePage => ({
  name,
  path,
  url: `${SITE}${path}`,
});

/** One entry per service page. City landing pages are left out. */
export const SERVICE_PAGES: ServicePage[] = [
  page("Auto Repair", "/auto-repair-fort-myers"),
  page("Auto Diagnostics", "/auto-diagnostics-fort-myers"),
  page("Check Engine Light Diagnosis", "/check-engine-light-diagnosis-fort-myers"),
  page("No-Start Diagnosis", "/no-start-diagnosis-fort-myers"),
  page("Auto Electrical Repair", "/auto-electrical-repair-fort-myers"),
  page(
    "ECU, PCM and TCM programming, module coding and relearns",
    "/module-programming-fort-myers",
  ),
  page("Alternator and Starter Repair", "/alternator-starter-repair-fort-myers"),
  page("Battery Replacement", "/battery-replacement-fort-myers"),
  page("Fuel System Repair", "/fuel-system-repair-fort-myers"),
  page("Engine Repair", "/engine-repair-fort-myers"),
  page("Engine Rebuild vs Replacement", "/engine-rebuild-vs-replacement-fort-myers"),
  page("Engine Knocking or Ticking Noise", "/engine-knocking-noise-fort-myers"),
  page("Blue Smoke & Burning Oil Diagnosis", "/blue-smoke-burning-oil-fort-myers"),
  page(
    "Blown Head Gasket & Overheating Damage",
    "/head-gasket-overheating-damage-fort-myers",
  ),
  page("Transmission Repair", "/transmission-repair-fort-myers"),
  page("Transmission Slipping or Shifting Hard", "/transmission-slipping-fort-myers"),
  page("Diesel Repair", "/diesel-repair-fort-myers"),
  page("Cooling System Repair", "/cooling-system-repair-fort-myers"),
  page("Walnut Blasting", "/walnut-blasting-fort-myers"),
  page("Exhaust & Emissions Repair", "/exhaust-emissions-repair-fort-myers"),
  page("AC Repair", "/ac-repair-fort-myers"),
  page("Brake Repair", "/brake-repair-fort-myers"),
  page("Suspension and Steering Repair", "/suspension-steering-repair-fort-myers"),
  page("Oil Change", "/oil-change-fort-myers"),
  page("Pre-Purchase Inspection", "/pre-purchase-inspection-fort-myers"),
  page("Car Detailing", "/detailing-fort-myers"),
  page(
    "Paint Correction, Paint Work and Detailing",
    "/paint-correction-detailing-fort-myers",
  ),
  page("Car Audio Installation", "/car-audio-installation-fort-myers"),
  page("Hot Rod Restoration", "/hot-rod-restoration-fort-myers"),
  page("Race Car Modifications", "/race-car-modifications-fort-myers"),
];

const CONTACT = {
  name: "Perfect Timing Auto Repair",
  phone: "(239) 397-2048",
  email: "fixingfortmyers@gmail.com",
  website: SITE,
  area: "Fort Myers and Southwest Florida",
  positioning:
    "A repair shop that works by appointment. It is not an on-demand mobile mechanic, a walk-in shop, or a 24/7 shop. Tony confirms the time and where the work is done by phone.",
};

const REQUESTS = {
  requestHours:
    "Repair requests are taken 24/7 by form, call, or text. An immediate reply or visit is not guaranteed.",
  confirmation:
    "Requested times are penciled in until Tony confirms by phone.",
  howToRequest:
    "Call or text (239) 397-2048, or use the repair request form at https://fixingfortmyers.com/#contact. This chat cannot submit a repair request.",
  chatLimits:
    "Do not enter names, phone numbers, email addresses, VINs, license plates, or street addresses in chat.",
};

/** Source: parts.html. */
const PARTS = {
  page: page("Order Parts", "/parts"),
  labor: "Flat book time at $160/hr.",
  markup:
    "The usual 20% parts markup is waived for now when parts are ordered through the shop.",
  suppliers:
    "Parts come from approved suppliers the shop trusts and runs on its own vehicles, like Bilstein shocks and struts. They are vetted, quality parts, not OEM-only. Ask about options if budget is tight.",
  whyOrderAhead:
    "Most of the time a car is stuck waiting on repairs, it is waiting for parts. Ordering approved parts before the visit cuts that downtime. Matching the part to the vehicle and confirming fitment helps prevent a second visit.",
  customerSupplied:
    "The shop does not warranty cheap customer-supplied parts. They can fail or fit wrong, which adds labor and comebacks.",
  confirmation:
    "The form sends a request, not an order. Tony confirms fitment and final pricing before anything is ordered or charged.",
};

/**
 * The site publishes no dollar range for any repair, so there is none here.
 * Add one only after it is published on a page.
 */
const PRICING = {
  laborRate: "$160/hr, flat book time.",
  roughLabor:
    "Rough labor is book hours times $160. Use this only when the visitor gives the book hours. It excludes parts, taxes, and any added work.",
  partsMarkup: PARTS.markup,
  repairRanges:
    "No price range is published for specific repairs. The vehicle, the parts, and what the inspection finds all change the price.",
  confirmation:
    "Any figure in chat is preliminary, not a quote. Tony confirms exact pricing after diagnosis, before work begins.",
  offers: [
    {
      offer:
        "50% off oil-change labor when the correct LIQUI MOLY oil is bought and prepaid through the shop. Oil, filter, taxes, and other work are separate.",
      url: `${SITE}/oil-change-fort-myers`,
    },
    {
      offer:
        "10% off walnut blasting on eligible engines with code WALNUT10. Offers cannot be combined.",
      url: `${SITE}/walnut-blasting-fort-myers`,
    },
  ],
};

const SAFETY = {
  rule:
    "For any of these, tell the visitor to stop driving and arrange a tow. Do not suggest driving to the shop, a test drive, or waiting for a callback first.",
  emergency:
    "Smoke, fire, a strong fuel smell, or unsafe traffic: get clear of the car and call 911 first.",
  stopDriving: [
    {
      sign: "Failing brakes: a soft or sinking pedal, grinding, or weak stopping",
      advice: "Pull over as soon as it is safe and arrange a tow.",
      url: `${SITE}/brake-repair-fort-myers`,
    },
    {
      sign: "Overheating or steam",
      advice:
        "Pull over when safe and shut the engine off. Never open a hot radiator or coolant cap. Arrange a tow.",
      url: `${SITE}/repair-guide-car-overheating`,
    },
    {
      sign: "Flashing check engine light",
      advice: "Pull over when safe, stop using the car, and arrange a tow.",
      url: `${SITE}/repair-guide-flashing-check-engine-light`,
    },
    {
      sign: "Fuel leak or strong fuel smell",
      advice:
        "Do not start or drive the car. Keep flames and sparks away, move clear, and arrange a tow.",
      url: `${SITE}/fuel-system-repair-fort-myers`,
    },
    {
      sign: "Loose steering, trouble holding the lane, or a broken suspension part",
      advice: "Pull over as soon as it is safe and arrange a tow.",
      url: `${SITE}/repair-guide-thud-over-bumps`,
    },
  ],
};

export const SHOP_FACTS = {
  contact: CONTACT,
  services: { area: CONTACT.area, pages: SERVICE_PAGES },
  requests: REQUESTS,
  parts: PARTS,
  pricing: PRICING,
  safety: SAFETY,
};

export type ShopFacts = typeof SHOP_FACTS;

export function shopFactsFor(
  topic: ShopTopic,
): ShopFacts | ShopFacts[keyof ShopFacts] {
  return topic === "all" ? SHOP_FACTS : SHOP_FACTS[topic];
}
