/** Public shop facts for the website chat assistant. No street address. */
export type ShopTopic = "contact" | "services" | "requests" | "all";

export type ContactFacts = {
  name: string;
  phone: string;
  email: string;
  website: string;
  area: string;
};

export type ServiceFacts = {
  name: string;
  services: string[];
  area: string;
};

export type RequestFacts = {
  requestHours: string;
  confirmation: string;
  howToRequest: string;
  chatLimits: string;
};

export type ShopFacts = ContactFacts &
  ServiceFacts &
  RequestFacts;

export const SHOP_FACTS: ShopFacts = {
  name: "Perfect Timing Auto Repair",
  phone: "(239) 397-2048",
  email: "fixingfortmyers@gmail.com",
  website: "https://fixingfortmyers.com",
  area: "Fort Myers and Southwest Florida",
  requestHours:
    "Repair requests are taken 24/7 by form, call, or text. An immediate reply or visit is not guaranteed.",
  confirmation:
    "Requested times are penciled in until Tony confirms by phone.",
  services: [
    "engine repair",
    "transmission repair",
    "diesel repair",
    "A/C repair",
    "brakes",
    "diagnostics",
    "electrical",
    "oil changes",
    "suspension and steering",
  ],
  howToRequest:
    "Call or text (239) 397-2048, or use the repair request form at https://fixingfortmyers.com/#contact. This chat cannot submit a repair request.",
  chatLimits:
    "Do not enter names, phone numbers, email addresses, VINs, license plates, or street addresses in chat.",
};

export function shopFactsFor(
  topic: ShopTopic,
): ContactFacts | ServiceFacts | RequestFacts | ShopFacts {
  if (topic === "contact") {
    return {
      name: SHOP_FACTS.name,
      phone: SHOP_FACTS.phone,
      email: SHOP_FACTS.email,
      website: SHOP_FACTS.website,
      area: SHOP_FACTS.area,
    };
  }
  if (topic === "services") {
    return {
      name: SHOP_FACTS.name,
      services: SHOP_FACTS.services,
      area: SHOP_FACTS.area,
    };
  }
  if (topic === "requests") {
    return {
      requestHours: SHOP_FACTS.requestHours,
      confirmation: SHOP_FACTS.confirmation,
      howToRequest: SHOP_FACTS.howToRequest,
      chatLimits: SHOP_FACTS.chatLimits,
    };
  }
  return {
    name: SHOP_FACTS.name,
    phone: SHOP_FACTS.phone,
    email: SHOP_FACTS.email,
    website: SHOP_FACTS.website,
    area: SHOP_FACTS.area,
    requestHours: SHOP_FACTS.requestHours,
    confirmation: SHOP_FACTS.confirmation,
    services: SHOP_FACTS.services,
    howToRequest: SHOP_FACTS.howToRequest,
    chatLimits: SHOP_FACTS.chatLimits,
  };
}
