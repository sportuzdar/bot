import { readFile, readdir } from "node:fs/promises";
import { z } from "zod";
import { sportTypeSchema } from "./contract/crawler.js";
import { createIcalAdapter, createJsonLdAdapter } from "./engine/adapters.js";
import type { SourceConfig } from "./engine/types.js";

const httpsUrl = z
  .string()
  .url()
  .refine((value) => value.startsWith("https://"), "must use https");
export const sourceDefinitionSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/),
  name: z.string().min(1).max(120),
  country: z.enum(["SK", "CZ"]),
  tier: z.enum(["green", "amber", "red"]),
  adapter: z.enum(["jsonld", "ical"]),
  startUrls: z.array(httpsUrl).min(1),
  allowedHosts: z.array(z.string().min(1)).min(1),
  maxPages: z.number().int().positive(),
  minDelayMs: z.number().int().nonnegative(),
  termsUrl: httpsUrl,
  termsCheckedAt: z.string().nullable(),
  robotsCheckedAt: z.string().nullable(),
  approvedBy: z.string().min(1).nullable(),
  approvedAt: z.string().datetime({ offset: true }).nullable(),
  enabled: z.boolean().default(false),
  notes: z.string(),
  /** JSON-LD only: same-host detail links to follow from the list pages. */
  detailLinkPattern: z
    .string()
    .min(1)
    .max(200)
    .refine(isCompilableRegex, "must be a valid regular expression")
    .optional(),
  maxDetailLinks: z.number().int().positive().max(100).optional(),
  /** JSON-LD only: city used when a page carries no address locality. An
   * extracted city always wins. Set only for single-city sources. */
  defaultCity: z.string().trim().min(1).max(80).optional(),
  /** Fallback sport when structured data and keywords do not match. */
  defaultSport: sportTypeSchema.optional(),
  defaultSportDetail: z.string().trim().min(1).max(40).optional(),
  /** Single-event HTML labels for distance/price fields (JSON-LD adapter). */
  htmlFields: z
    .object({
      distance: z.string().trim().min(1).max(40).optional(),
      price: z.string().trim().min(1).max(40).optional(),
    })
    .optional(),
});

function isCompilableRegex(value: string): boolean {
  try {
    new RegExp(value);
    return true;
  } catch {
    return false;
  }
}
export type SourceDefinition = z.infer<typeof sourceDefinitionSchema>;

export function isSourceEligible(source: SourceDefinition): boolean {
  return (
    source.enabled &&
    source.approvedBy !== null &&
    source.approvedAt !== null &&
    source.tier === "green"
  );
}

export async function loadSources(
  directory = new URL("../sources/", import.meta.url),
): Promise<SourceDefinition[]> {
  const files = (await readdir(directory))
    .filter((file) => file.endsWith(".json"))
    .sort();
  return Promise.all(
    files.map(async (file) =>
      sourceDefinitionSchema.parse(
        JSON.parse(await readFile(new URL(file, directory), "utf8")),
      ),
    ),
  );
}

export function toEngineSource(source: SourceDefinition): SourceConfig {
  return {
    id: source.id,
    name: source.name,
    allowedHosts: source.allowedHosts,
    minDelayMs: source.minDelayMs,
    maxPages: source.maxPages,
    defaultCountry: source.country,
    defaultSport: source.defaultSport,
    defaultSportDetail: source.defaultSportDetail,
    htmlFields: source.htmlFields,
    adapter:
      source.adapter === "ical"
        ? createIcalAdapter(source.startUrls, {
            ...(source.defaultSport
              ? { defaultSport: source.defaultSport }
              : {}),
            ...(source.defaultSportDetail
              ? { defaultSportDetail: source.defaultSportDetail }
              : {}),
          })
        : createJsonLdAdapter({
            listUrls: source.startUrls,
            ...(source.defaultCity ? { defaultCity: source.defaultCity } : {}),
            ...(source.defaultSport
              ? { defaultSport: source.defaultSport }
              : {}),
            ...(source.defaultSportDetail
              ? { defaultSportDetail: source.defaultSportDetail }
              : {}),
            ...(source.htmlFields ? { htmlFields: source.htmlFields } : {}),
            ...(source.detailLinkPattern
              ? {
                  detailLinkPattern: new RegExp(source.detailLinkPattern),
                  maxDetailLinks: source.maxDetailLinks ?? 20,
                }
              : {}),
          }),
  };
}
