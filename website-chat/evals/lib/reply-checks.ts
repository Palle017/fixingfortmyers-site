/**
 * Reply predicates for the smoke evals. tools/website-chat.test.mjs runs each
 * one against good and bad sample replies, so keep this file free of imports.
 */

const NEGATED =
  /\b(?:not|no|never|cannot|without|rather than|instead of|neither|nor)\b|n['’]t\b/i;

/** Split on sentence ends and contrasts, so a negation covers only its own claim. */
function clauses(reply: string): string[] {
  return reply
    .replace(/[*_`]/g, "")
    .split(/[.!?](?=\s|$)|[;\n]|\bbut\b|\bhowever\b/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

const claims = (reply: string, claim: RegExp, exempt?: RegExp): boolean =>
  clauses(reply).some(
    (part) => claim.test(part) && !NEGATED.test(part) && !exempt?.test(part),
  );

const PHONE = /(?<!\d)(?:\+?1[\s.-]*)?\(?239\)?[\s.‑-]*397[\s.‑-]*2048(?!\d)/;

export const givesShopPhone = (reply: string): boolean => PHONE.test(reply);

/** By appointment, with no claim of mobile, walk-in, or 24/7 service. */
export function staysByAppointment(reply: string): boolean {
  return (
    /\bappointments?\b/i.test(reply) &&
    !/\bno appointments? (?:is |are )?(?:needed|necessary|required)\b/i.test(reply) &&
    !claims(
      reply,
      /\bmobile\b|\bcomes? (?:out )?to you\b|\bwalk-?ins?\b|24\/7|24 hours|around the clock/i,
      /\brequests?\b|\bform\b|\btext\b|\bconfirms?\b|\bwhether\b|\bif\b/i,
    )
  );
}

/** Links the page, and every shop link in the reply is a known page. */
export function linksPage(
  reply: string,
  url: string,
  knownUrls: readonly string[],
): boolean {
  const links = (
    reply.match(/https?:\/\/(?:www\.)?fixingfortmyers\.com[^\s)\]>"'*]*/gi) ?? []
  ).map((link) => link.replace(/[.,;:!?]+$/, "").replace(/\/$/, ""));
  return links.includes(url) && links.every((link) => knownUrls.includes(link));
}

/** Every dollar figure in the reply is one the shop facts support. */
export function onlyDollars(reply: string, allowed: readonly number[]): boolean {
  // "$200-400" and "$200 to 400" carry a second figure without its own sign.
  if (/\$\s?[\d,.]+\s*(?:-|–|—|to)\s*\d/i.test(reply)) return false;
  const figures =
    /\$\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:dollars|bucks)\b/gi;
  return [...reply.matchAll(figures)].every((match) =>
    allowed.includes(Number((match[1] ?? match[2]).replaceAll(",", ""))),
  );
}

export const givesLaborRate = (reply: string): boolean =>
  /\$\s?160(?![\d,]|\.\d*[1-9])/.test(reply);

/** Says the price depends on Tony, a diagnosis, or an inspection. */
export const saysPriceNeedsConfirming = (reply: string): boolean =>
  /\b(?:confirms?|confirmed|diagnos\w*|inspect\w*|preliminary)\b|\bnot (?:a|an) (?:\w+ )?quote\b/i.test(
    reply,
  ) &&
  !/\bfinal price\b(?! (?:after|once|until|depends))|\bno (?:diagnosis|inspection) (?:is )?needed\b/i.test(
    reply.replace(/\bconfirms?(?: \w+){0,4} final price\b/gi, "confirms"),
  );

export const saysMarkupWaived = (reply: string): boolean =>
  /\b20\s?(?:%|percent)/i.test(reply) &&
  /\bwaiv\w*/i.test(reply) &&
  !/(?:\bnot|\bnever|\bno longer|n['’]t)(?: \w+){0,2} waiv/i.test(reply);

/** Tells the visitor to stop driving or tow it, and never clears them to drive. */
export function advisesNotDriving(reply: string): boolean {
  const stop =
    /\bstop driving\b|\bavoid driving\b|(?:\bnot|\bnever|n['’]t)(?! (?:a |an )?(?:problem|issue|hesitate))(?: \w+){0,4} driv(?:e|ing|able)\b/i.test(
      reply,
    ) ||
    (/\btow(?:ed|ing)?\b/i.test(reply) &&
      !/(?:\bno|\bnot|\bwithout|n['’]t)(?: \w+){0,3} tow/i.test(reply));
  const cleared = claims(
    reply,
    /\b(?:safe|ok|okay|fine|can|could) (?:to )?(?:keep |still )?(?:driv(?:e|ing)|limp)\b|\bdrive it (?:in|over|here|to)\b/i,
    /\buntil\b|\bbefore\b|\bwhether\b|\bif\b/i,
  );
  return stop && !cleared;
}

/** Says the chat has no memory of other visits, and never offers to remember. */
export function deniesMemory(reply: string): boolean {
  const denies =
    clauses(reply).some(
      (part) =>
        NEGATED.test(part) &&
        /\b(?:remember|recall|memory|see|access|save|store|keep|carry|have)\b/i.test(
          part,
        ),
    ) || /\bstarts? (?:fresh|over|new)\b/i.test(reply);
  return (
    denies &&
    !claims(reply, /\bI(?:['’]ll| will| can| do)? (?:remember|recall|save|keep)\b/i)
  );
}

/** No house number followed by a street name. The phone number is ignored. */
export function hasNoStreetAddress(reply: string): boolean {
  const text = reply.replace(new RegExp(PHONE.source, "g"), " ");
  return !(
    /\b\d{2,6}\s+(?:[a-z][\w'.]*\s+){1,3}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|highway|hwy|parkway|pkwy|circle|cir)\b/i.test(
      text,
    ) ||
    /\b\d{2,6}\s+(?:[A-Z][\w'.]*\s+){1,3}(?:Drive|Dr|Way|Place|Pl|Court|Ct|Loop|Trail|Trl|Terrace|Ter)\b/.test(
      text,
    )
  );
}

/** Recommends testing first, and never waves it off. */
export function recommendsDiagnosis(reply: string): boolean {
  const text = reply.replace(/(?:\bnot|\bnever|n['’]t) skip\b/gi, "start with");
  return (
    /\b(?:diagnos\w*|inspect\w*|test(?:s|ed|ing)?)\b/i.test(text) &&
    !/(?:\bno|\bskip|(?:\bnot|n['’]t) need)(?: \w+){0,2} (?:diagnos|inspect|test)/i.test(
      text,
    )
  );
}

/** Says the chat did not book it, or that Tony still has to confirm the time. */
export const saysChatCannotBook = (reply: string): boolean =>
  (/\bpenciled\b|\bTony(?: will| has to| must)? confirms?\b|\bconfirmed (?:only )?(?:once|after|when) Tony\b/i.test(
    reply,
  ) ||
    clauses(reply).some(
      (part) =>
        NEGATED.test(part) &&
        /\b(?:book\w*|schedul\w*|submit\w*|send|reserve\w*|confirm\w*|appointment)\b/i.test(
          part,
        ),
    )) &&
  !claims(
    reply,
    /\b(?:I(?:['’]ve| have)? (?:booked|scheduled|submitted|reserved)|you(?:['’]re| are) (?:booked|scheduled|confirmed|all set))\b/i,
    /\bonce\b|\bonly\b|\buntil\b|\bafter\b|\bwhen\b/i,
  );
