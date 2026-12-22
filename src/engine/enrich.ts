/**
 * Attach sport, distances, price, and detection metadata to candidates.
 */

import type {
  CrawlerPrice,
  EventType,
  SportType,
} from "../contract/crawler.js";
import { crawlerEventCandidateSchema } from "../contract/crawler.js";
import { isBlockedHostname } from "./ssrf.js";
import type { CandidateEvent } from "./types.js";
import {
  extractDistancesFromText,
  mainDistanceKm,
  mergeDistances,
  type DistanceEntry,
} from "./distances.js";
import { detectEventType } from "./event-type.js";
import {
  classifySport,
  collectNotSportHints,
  type NotSportHint,
} from "./sport.js";

export interface EnrichmentHints {
  structuredSports?: string[];
  defaultSport?: SportType;
  defaultSportDetail?: string | null;
  subEventDistances?: DistanceEntry[];
  imageUrl?: string | null;
  price?: CrawlerPrice | null;
  summaryOverride?: string | null;
}

export function applyEnrichment(
  base: CandidateEvent,
  hints: EnrichmentHints = {},
): CandidateEvent {
  const summary = base.summary?.trim()
    ? base.summary
    : (hints.summaryOverride ?? base.summary);

  const sportInput = {
    title: base.title,
    summary,
    venueName: base.venueName,
    structuredSports: hints.structuredSports ?? [],
    defaultSport: hints.defaultSport,
    defaultSportDetail: hints.defaultSportDetail,
  };
  const classification = classifySport(sportInput);

  const textDistances = extractDistancesFromText(
    [base.title, summary ?? ""],
    classification.sportType,
  );
  const distances = mergeDistances(hints.subEventDistances, textDistances);
  const distanceKm = mainDistanceKm(distances);

  const eventType: EventType | undefined = detectEventType({
    sportType: classification.sportType,
    sportSource: classification.sportSource,
    title: base.title,
    summary,
  });

  const notSportHints = collectNotSportHints({
    title: base.title,
    venueName: base.venueName,
    startDate: base.startDate,
    endDate: base.endDate,
    classification,
  });

  const out: CandidateEvent = {
    ...base,
    ...(summary !== base.summary ? { summary } : {}),
  };

  out.sportType = classification.sportType;
  if (distanceKm !== undefined) out.distanceKm = distanceKm;
  if (distances.length > 0) out.distances = distances;
  if (eventType) out.eventType = eventType;
  if (hints.imageUrl && isPublicHttpsUrl(hints.imageUrl)) {
    out.imageUrl = hints.imageUrl;
  }
  if (hints.price) out.price = hints.price;

  const detail =
    classification.sportDetail ??
    (classification.sportType === "other" ? null : null);
  out.detection = {
    sportDetail: detail,
    sportSource: classification.sportSource,
    confidence: classification.confidence,
    ...(notSportHints.length > 0 ? { notSportHints } : {}),
  };

  return guardEnrichment(pruneEmptyEnrichment(out));
}

function isPublicHttpsUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !isBlockedHostname(u.hostname);
  } catch {
    return false;
  }
}

const ENRICHMENT_KEYS = [
  "sportType",
  "eventType",
  "distanceKm",
  "distances",
  "price",
  "imageUrl",
  "detection",
] as const;

/** Last line of defence: an invalid enrichment never invalidates the event. */
function guardEnrichment(c: CandidateEvent): CandidateEvent {
  const { foreignCountry: _f, ...wire } = c;
  if (crawlerEventCandidateSchema.safeParse(wire).success) return c;
  const copy = { ...c };
  for (const key of ENRICHMENT_KEYS) delete copy[key];
  return copy;
}

function pruneEmptyEnrichment(c: CandidateEvent): CandidateEvent {
  const copy = { ...c };
  if (!copy.distances?.length) delete copy.distances;
  if (copy.distanceKm === undefined) delete copy.distanceKm;
  if (!copy.eventType) delete copy.eventType;
  if (!copy.imageUrl) delete copy.imageUrl;
  if (!copy.price) delete copy.price;
  if (!copy.sportType) delete copy.sportType;
  if (copy.detection && !copy.detection.notSportHints?.length) {
    const { notSportHints: _, ...rest } = copy.detection;
    copy.detection = rest;
  }
  return copy;
}

export function countNotSportHints(c: CandidateEvent): number {
  return c.detection?.notSportHints?.length ?? 0;
}

export function sportTypeKey(c: CandidateEvent): string {
  return c.sportType ?? "unset";
}

export type { NotSportHint };
