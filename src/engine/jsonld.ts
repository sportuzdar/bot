/**
 * schema.org Event extraction from JSON-LD (`<script type="application/ld+json">`).
 *
 * Pure + defensive: any malformed block is skipped, never thrown. Only
 * `Event` and its sport-relevant subtypes are accepted; `@graph`, arrays and
 * `ItemList` wrappers are unwrapped.
 */

import type { CrawlerPrice, SportType } from "../contract/crawler.js";
import { applyEnrichment, type EnrichmentHints } from "./enrich.js";
import { parseKmFromSubEventName } from "./distances.js";
import {
  extractHtmlLabelledFields,
  extractHtmlPageFallbacks,
  parseHtmlDistanceField,
  parseHtmlPriceField,
  type HtmlFieldLabels,
} from "./html-page.js";
import { CRAWLER_LIMITS } from "./limits.js";
import {
  isForeignCountry,
  normalizeCountry,
  toIsoInstant,
} from "./normalize.js";
import {
  cleanCoordinate,
  cleanShort,
  cleanSummary,
  cleanTitle,
  cleanUrl,
} from "./sanitize.js";
import type { CandidateEvent, FetchedDocument } from "./types.js";

const ACCEPTED = new Set(["event", "sportsevent", "sportevent", "race"]);

const MAX_JSON_DEPTH = 6;

const MAX_TAG_CHARS = 1_000;

/** Linear-time scan for `<script type="application/ld+json">` bodies. */
export function extractJsonLdBlocks(html: string): unknown[] {
  const out: unknown[] = [];
  const lower = html.toLowerCase();
  let pos = 0;
  while (out.length < 50) {
    const open = lower.indexOf("<script", pos);
    if (open < 0) break;
    const tagEnd = lower.indexOf(">", open);
    if (tagEnd < 0) break;
    pos = tagEnd + 1;
    if (tagEnd - open > MAX_TAG_CHARS) continue;
    if (!lower.slice(open, tagEnd).includes("application/ld+json")) continue;
    const close = lower.indexOf("</script", pos);
    if (close < 0) break;
    try {
      out.push(JSON.parse(html.slice(pos, close).trim()));
    } catch {
      // Malformed JSON-LD is common; skip.
    }
    pos = close + 1;
  }
  return out;
}

type Json = Record<string, unknown>;

function isObj(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function typesOf(node: Json): string[] {
  const t = node["@type"];
  const list = Array.isArray(t) ? t : [t];
  return list
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.replace(/^.*[/#]/, "").toLowerCase());
}

function collectEventNodes(root: unknown, depth = 0, acc: Json[] = []): Json[] {
  if (
    depth > MAX_JSON_DEPTH ||
    acc.length >= CRAWLER_LIMITS.maxCandidatesPerDocument
  ) {
    return acc;
  }
  if (Array.isArray(root)) {
    for (const item of root) collectEventNodes(item, depth + 1, acc);
    return acc;
  }
  if (!isObj(root)) return acc;
  if (typesOf(root).some((t) => ACCEPTED.has(t))) acc.push(root);
  for (const key of [
    "@graph",
    "itemListElement",
    "item",
    "mainEntity",
    "subEvent",
  ]) {
    if (key in root) collectEventNodes(root[key], depth + 1, acc);
  }
  return acc;
}

function indexById(
  root: unknown,
  depth = 0,
  map = new Map<string, Json>(),
): Map<string, Json> {
  if (depth > MAX_JSON_DEPTH) return map;
  if (Array.isArray(root)) {
    for (const item of root) indexById(item, depth + 1, map);
    return map;
  }
  if (!isObj(root)) return map;
  const id = root["@id"];
  if (typeof id === "string" && id) {
    const prev = map.get(id);
    if (!prev || (typeof root.name === "string" && !prev.name)) {
      map.set(id, root);
    }
  }
  for (const value of Object.values(root)) {
    if (typeof value === "object" && value !== null) {
      indexById(value, depth + 1, map);
    }
  }
  return map;
}

function first(v: unknown): unknown {
  return Array.isArray(v) ? v[0] : v;
}

function nameOf(v: unknown, idIndex?: Map<string, Json>): string | null {
  const x = first(v);
  if (typeof x === "string") return cleanShort(x);
  if (isObj(x)) {
    if (!x.name && typeof x["@id"] === "string" && idIndex) {
      const ref = idIndex.get(x["@id"]);
      if (ref) return cleanShort(ref.name);
    }
    return cleanShort(x.name);
  }
  return null;
}

function sportStrings(node: Json): string[] {
  const raw = node.sport;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: string[] = [];
  for (const item of list) {
    if (typeof item === "string") out.push(item);
    else if (isObj(item) && typeof item.name === "string") out.push(item.name);
  }
  return out;
}

function imageUrlOf(node: Json, docUrl: string): string | null {
  const img = first(node.image);
  if (typeof img === "string") return cleanUrl(img, docUrl);
  if (isObj(img) && typeof img.url === "string") {
    return cleanUrl(img.url, docUrl);
  }
  return null;
}

function priceFromOffers(node: Json): CrawlerPrice | null {
  const offers = first(node.offers);
  if (!isObj(offers)) return null;
  let amount: number | null = null;
  const rawPrice = offers.price;
  if (
    typeof rawPrice === "number" &&
    Number.isFinite(rawPrice) &&
    rawPrice >= 0
  ) {
    amount = rawPrice;
  } else if (typeof rawPrice === "string" && rawPrice.trim() !== "") {
    const n = Number(rawPrice.replace(",", ".").trim());
    if (Number.isFinite(n) && n >= 0) amount = n;
  }
  if (amount !== null && amount > 10_000_000) amount = null;
  let currency: "EUR" | "CZK" | null = null;
  const cur = offers.priceCurrency;
  if (typeof cur === "string") {
    const u = cur.trim().toUpperCase();
    if (u === "EUR" || u === "CZK") currency = u;
  }
  if (amount === null && currency === null) return null;
  return { amount, currency, note: null };
}

function distancesFromSubEvents(
  sub: unknown,
): EnrichmentHints["subEventDistances"] {
  const list = Array.isArray(sub) ? sub : sub ? [sub] : [];
  const out: NonNullable<EnrichmentHints["subEventDistances"]> = [];
  for (const item of list) {
    const name =
      typeof item === "string"
        ? item
        : isObj(item) && typeof item.name === "string"
          ? item.name
          : null;
    if (!name) continue;
    const d = parseKmFromSubEventName(name);
    if (d) out.push(d);
  }
  return out;
}

function parseLocation(loc: unknown): {
  city: string | null;
  country: CandidateEvent["countryCode"];
  foreign: boolean;
  venue: string | null;
  lat: number | null;
  lon: number | null;
} {
  const l = first(loc);
  const none = {
    city: null,
    country: null,
    foreign: false,
    venue: null,
    lat: null,
    lon: null,
  };
  if (typeof l === "string") return { ...none, venue: cleanShort(l) };
  if (!isObj(l)) return none;
  const addr = first(l.address);
  let city: string | null = null;
  let country: CandidateEvent["countryCode"] = null;
  let foreign = false;
  if (isObj(addr)) {
    city = cleanShort(addr.addressLocality);
    const c = isObj(addr.addressCountry)
      ? addr.addressCountry.name
      : addr.addressCountry;
    country = normalizeCountry(c);
    foreign = isForeignCountry(c);
  } else if (typeof addr === "string") {
    city = cleanShort(addr);
  }
  const geo = isObj(l.geo) ? l.geo : null;
  return {
    city,
    country,
    foreign,
    venue: cleanShort(l.name),
    lat: geo ? cleanCoordinate(geo.latitude, -90, 90) : null,
    lon: geo ? cleanCoordinate(geo.longitude, -180, 180) : null,
  };
}

function slugKey(title: string, start: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${slug}-${start.slice(0, 10)}`;
}

export interface JsonLdParseOptions {
  /** Used only when the page yields no city of its own. */
  defaultCity?: string;
  defaultSport?: SportType;
  defaultSportDetail?: string | null;
  htmlFields?: HtmlFieldLabels;
}

function hintsFromNode(
  node: Json,
  docUrl: string,
  opts: JsonLdParseOptions,
): EnrichmentHints {
  return {
    structuredSports: sportStrings(node),
    defaultSport: opts.defaultSport,
    defaultSportDetail: opts.defaultSportDetail,
    subEventDistances: distancesFromSubEvents(node.subEvent),
    imageUrl: imageUrlOf(node, docUrl),
    price: priceFromOffers(node),
  };
}

function toBaseCandidate(
  node: Json,
  doc: FetchedDocument,
  opts: JsonLdParseOptions,
  idIndex: Map<string, Json>,
): { base: CandidateEvent; hints: EnrichmentHints } | null {
  const title = cleanTitle(node.name);
  const start = toIsoInstant(node.startDate);
  if (!title || !start) return null;

  const loc = parseLocation(node.location);
  const docUrl = doc.url;
  const eventUrl =
    cleanUrl(node.url, docUrl) ??
    cleanUrl(`${docUrl}#${slugKey(title, start)}`, undefined, true);
  const offers = first(node.offers);
  const registrationUrl = isObj(offers) ? cleanUrl(offers.url, docUrl) : null;

  const base: CandidateEvent = {
    kind: "event",
    externalKey: `${(eventUrl ?? `${docUrl}#${title}`).slice(0, 289)}@${start.slice(0, 10)}`,
    title,
    startDate: start,
    endDate: toIsoInstant(node.endDate),
    city: loc.city ?? opts.defaultCity ?? null,
    countryCode: loc.country,
    ...(loc.foreign ? { foreignCountry: true } : {}),
    venueName: loc.venue,
    organizerName: nameOf(node.organizer, idIndex),
    eventUrl,
    registrationUrl,
    summary: cleanSummary(node.description),
    latitude: loc.lat,
    longitude: loc.lon,
  };

  return { base, hints: hintsFromNode(node, docUrl, opts) };
}

function enrichSingleEventPage(
  items: { base: CandidateEvent; hints: EnrichmentHints }[],
  doc: FetchedDocument,
  opts: JsonLdParseOptions,
): CandidateEvent[] {
  if (items.length !== 1) {
    return items.map(({ base, hints }) => applyEnrichment(base, hints));
  }
  const { base, hints } = items[0]!;
  const fallbacks = extractHtmlPageFallbacks(doc.body, doc.url);
  const merged: EnrichmentHints = { ...hints };
  if (!base.summary?.trim()) {
    merged.summaryOverride = fallbacks.summaryFallback;
  }
  if (!merged.imageUrl) {
    merged.imageUrl = fallbacks.ogImageUrl;
  }
  if (opts.htmlFields) {
    const labelled = extractHtmlLabelledFields(doc.body, opts.htmlFields);
    const dist = parseHtmlDistanceField(labelled.distanceText);
    if (dist) {
      merged.subEventDistances = mergeSubEvents(merged.subEventDistances, [
        dist,
      ]);
    }
    const htmlPrice = parseHtmlPriceField(labelled.priceText);
    if (htmlPrice && !merged.price) merged.price = htmlPrice;
  }
  const summary = merged.summaryOverride ?? base.summary;
  return [applyEnrichment({ ...base, summary }, merged)];
}

function mergeSubEvents(
  a: EnrichmentHints["subEventDistances"],
  b: { label: string; km: number }[],
): EnrichmentHints["subEventDistances"] {
  return [...(a ?? []), ...b];
}

/** Parse every schema.org Event in an HTML document. Never throws. */
export function parseJsonLdEvents(
  doc: FetchedDocument,
  opts: JsonLdParseOptions = {},
): CandidateEvent[] {
  try {
    const blocks = extractJsonLdBlocks(doc.body);
    const idIndex = new Map<string, Json>();
    for (const b of blocks) indexById(b, 0, idIndex);

    const nodes = blocks.flatMap((b) => collectEventNodes(b));
    const items: { base: CandidateEvent; hints: EnrichmentHints }[] = [];
    for (const n of nodes) {
      const c = toBaseCandidate(n, doc, opts, idIndex);
      if (c) items.push(c);
      if (items.length >= CRAWLER_LIMITS.maxCandidatesPerDocument) break;
    }
    return enrichSingleEventPage(items, doc, opts);
  } catch {
    return [];
  }
}

/** Same-host https links found in HTML (for optional detail-page following). */
export function extractLinks(
  html: string,
  base: string,
  pattern: RegExp,
  limit: number,
): string[] {
  const seen = new Set<string>();
  let baseHost = "";
  try {
    baseHost = new URL(base).host;
  } catch {
    return [];
  }
  const lower = html.toLowerCase();
  let pos = 0;
  let scanned = 0;
  while (seen.size < limit && scanned < 5_000) {
    const open = lower.indexOf("<a", pos);
    if (open < 0) break;
    scanned++;
    const end = lower.indexOf(">", open);
    if (end < 0) break;
    pos = end + 1;
    if (end - open > MAX_TAG_CHARS) continue;
    const m = /\shref\s*=\s*["']([^"']{1,500})["']/i.exec(
      html.slice(open, end),
    );
    if (!m) continue;
    const u = cleanUrl(m[1], base);
    if (!u) continue;
    try {
      if (new URL(u).host !== baseHost) continue;
    } catch {
      continue;
    }
    if (pattern.test(u)) seen.add(u);
  }
  return [...seen];
}
