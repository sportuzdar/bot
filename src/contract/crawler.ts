import { z } from "zod";

export const COUNTRY_CODES = ["SK", "CZ"] as const;
export const countryCodeSchema = z.enum(COUNTRY_CODES);
export type ApiCountryCode = z.infer<typeof countryCodeSchema>;

export const CRAWLER_SCHEMA_VERSION = 1 as const;
export const CRAWLER_MAX_CANDIDATES = 200;
export const CRAWLER_MAX_BODY_BYTES = 1_000_000;

export const crawlerSourceIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,59}$/, "source id must be lowercase [a-z0-9-]");

const httpsUrl = z
  .string()
  .max(500)
  .regex(
    /^https:\/\/[^\s@/?#]+([/?#]\S*)?$/,
    "must be an https URL without credentials",
  );
const isoInstant = z.string().max(40).datetime({ offset: true });

export const SPORT_TYPES = [
  "running",
  "cycling",
  "triathlon",
  "swimming",
  "multisport",
  "other",
  "trail",
  "lyze",
  "futbal",
  "hokej",
  "tenis",
] as const;
export const sportTypeSchema = z.enum(SPORT_TYPES);
export type SportType = z.infer<typeof sportTypeSchema>;

export const EVENT_TYPES = [
  "race",
  "training",
  "expo",
  "camp",
  "other",
  "fun_run",
  "trail_race",
  "relay",
] as const;
export const eventTypeSchema = z.enum(EVENT_TYPES);
export type EventType = z.infer<typeof eventTypeSchema>;

export const SPORT_SOURCES = [
  "structured",
  "source_default",
  "title",
  "description",
  "venue",
  "none",
] as const;
export const sportSourceSchema = z.enum(SPORT_SOURCES);
export type SportSource = z.infer<typeof sportSourceSchema>;

export const SPORT_CONFIDENCE = ["high", "medium", "low"] as const;
export const sportConfidenceSchema = z.enum(SPORT_CONFIDENCE);
export type SportConfidence = z.infer<typeof sportConfidenceSchema>;

export const NOT_SPORT_HINTS = [
  "no_sport_signal",
  "lecture_or_party_word",
  "long_date_range",
  "no_venue",
] as const;

const distanceEntrySchema = z.object({
  label: z.string().min(1).max(40),
  km: z.number().positive().max(999.999),
});

const priceCurrencySchema = z.enum(["EUR", "CZK"]);

export const crawlerPriceSchema = z.object({
  amount: z.number().nonnegative().nullable(),
  currency: priceCurrencySchema.nullable(),
  note: z.string().max(120).nullable(),
});
export type CrawlerPrice = z.infer<typeof crawlerPriceSchema>;

const detectionSchema = z.object({
  sportDetail: z.string().max(40).nullable(),
  sportSource: sportSourceSchema,
  confidence: sportConfidenceSchema,
  notSportHints: z.array(z.enum(NOT_SPORT_HINTS)).max(5).optional(),
});

export const crawlerEventCandidateSchema = z.object({
  kind: z.literal("event"),
  externalKey: z.string().min(1).max(300),
  title: z.string().min(1).max(200),
  startDate: isoInstant,
  endDate: isoInstant.nullable(),
  city: z.string().max(120).nullable(),
  countryCode: countryCodeSchema.nullable(),
  venueName: z.string().max(120).nullable(),
  organizerName: z.string().max(120).nullable(),
  eventUrl: httpsUrl.nullable(),
  registrationUrl: httpsUrl.nullable(),
  summary: z.string().max(600).nullable(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  sportType: sportTypeSchema.nullable().optional(),
  eventType: eventTypeSchema.nullable().optional(),
  distanceKm: z.number().positive().max(999.999).nullable().optional(),
  distances: z.array(distanceEntrySchema).max(10).nullable().optional(),
  price: crawlerPriceSchema.nullable().optional(),
  imageUrl: httpsUrl.nullable().optional(),
  detection: detectionSchema.nullable().optional(),
});
export type CrawlerEventCandidate = z.infer<typeof crawlerEventCandidateSchema>;

export const crawlerCandidateSchema = z.discriminatedUnion("kind", [
  crawlerEventCandidateSchema,
]);
export type CrawlerCandidate = z.infer<typeof crawlerCandidateSchema>;

export const crawlerIngestRequestSchema = z.object({
  schemaVersion: z.literal(CRAWLER_SCHEMA_VERSION),
  source: z.object({
    id: crawlerSourceIdSchema,
    name: z.string().min(1).max(120),
  }),
  fetchedAt: isoInstant,
  candidates: z.array(crawlerCandidateSchema).max(CRAWLER_MAX_CANDIDATES),
});
export type CrawlerIngestRequest = z.infer<typeof crawlerIngestRequestSchema>;

export const CRAWLER_OUTCOMES = ["created", "duplicate", "rejected"] as const;
export const crawlerCandidateResultSchema = z.object({
  externalKey: z.string(),
  outcome: z.enum(CRAWLER_OUTCOMES),
  reason: z.string().optional(),
  submissionId: z.string().optional(),
});
export type CrawlerCandidateResult = z.infer<
  typeof crawlerCandidateResultSchema
>;
export const crawlerIngestResponseSchema = z.object({
  schemaVersion: z.literal(CRAWLER_SCHEMA_VERSION),
  sourceId: crawlerSourceIdSchema,
  counts: z.object({
    received: z.number().int(),
    created: z.number().int(),
    duplicate: z.number().int(),
    rejected: z.number().int(),
  }),
  results: z.array(crawlerCandidateResultSchema),
});
export type CrawlerIngestResponse = z.infer<typeof crawlerIngestResponseSchema>;
