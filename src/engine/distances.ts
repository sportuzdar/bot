/**
 * Conservative distance extraction from free text and sub-event labels.
 */

import { foldAscii } from "./sport.js";

export interface DistanceEntry {
  label: string;
  km: number;
}

const MAX_DISTANCES = 10;
// Receiver stores numeric(6,3): anything above 999.999 is dropped.
const MAX_KM = 999.999;

const KM_RE = /(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:km|kilometr)(?![a-z0-9/])/gi;

function parseKm(raw: string): number | null {
  const n = Number(raw.replace(",", "."));
  if (!Number.isFinite(n) || n <= 0 || n > MAX_KM) return null;
  return Math.round(n * 10) / 10;
}

function namedDistances(text: string, sportType?: string): DistanceEntry[] {
  if (sportType !== "running" && sportType !== "trail") return [];
  const out: DistanceEntry[] = [];
  const words = foldAscii(text).split(/[^a-z0-9]+/, 400);
  for (const w of words) {
    if (w.startsWith("pulmaraton") || w.startsWith("polmaraton")) {
      out.push({ label: "Půlmaraton", km: 21.1 });
    } else if (w.startsWith("maraton")) {
      out.push({ label: "Maraton", km: 42.2 });
    }
  }
  return out;
}

function capLabel(label: string): string {
  const t = label.trim();
  return t.length > 40 ? t.slice(0, 40).trimEnd() : t;
}

function dedupe(entries: DistanceEntry[]): DistanceEntry[] {
  const seen = new Set<string>();
  const out: DistanceEntry[] = [];
  for (const e of entries) {
    const key = `${e.km}:${foldAscii(e.label)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
    if (out.length >= MAX_DISTANCES) break;
  }
  return out;
}

export function parseKmFromSubEventName(name: string): DistanceEntry | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const m = /(\d{1,4}(?:[.,]\d{1,2})?)\s*km/i.exec(trimmed);
  if (m) {
    const km = parseKm(m[1]!);
    if (km) return { label: capLabel(trimmed), km };
  }
  const bare = /^(\d{1,4})\s*$/i.exec(trimmed);
  if (bare) {
    const km = parseKm(bare[1]!);
    if (km) return { label: capLabel(`${bare[1]} km`), km };
  }
  return null;
}

export function extractDistancesFromText(
  parts: string[],
  sportType?: string,
): DistanceEntry[] {
  const entries: DistanceEntry[] = [];
  const blob = parts.filter(Boolean).join(" ");
  if (!blob) return entries;

  entries.push(...namedDistances(blob, sportType));

  let m: RegExpExecArray | null;
  KM_RE.lastIndex = 0;
  while ((m = KM_RE.exec(blob)) && entries.length < MAX_DISTANCES * 2) {
    const km = parseKm(m[1]!);
    if (!km) continue;
    entries.push({ label: capLabel(`${m[1]!.replace(".", ",")} km`), km });
  }

  return dedupe(entries);
}

export function mergeDistances(
  ...lists: (DistanceEntry[] | undefined)[]
): DistanceEntry[] {
  return dedupe(lists.flatMap((l) => l ?? []));
}

export function mainDistanceKm(entries: DistanceEntry[]): number | undefined {
  if (entries.length === 0) return undefined;
  return Math.max(...entries.map((e) => e.km));
}

/** Parse "30-40 km" or "30 – 40 km" ranges; returns upper bound. */
export function parseDistanceRangeKm(value: string): {
  label: string;
  km: number;
} | null {
  const t = value.trim();
  const m =
    /^(?:do\s+|cca\s+|asi\s+)?(\d{1,4}(?:[.,]\d{1,2})?)\s*[-–—]\s*(\d{1,4}(?:[.,]\d{1,2})?)\s*km/i.exec(
      t,
    );
  if (m) {
    const upper = parseKm(m[2]!);
    const lower = parseKm(m[1]!);
    if (upper) {
      return {
        label: capLabel(m[0]),
        km: upper,
      };
    }
    if (lower) return { label: capLabel(m[0]), km: lower };
  }
  const single =
    /^(?:do\s+|cca\s+|asi\s+)?(\d{1,4}(?:[.,]\d{1,2})?)\s*km/i.exec(t);
  if (single) {
    const km = parseKm(single[1]!);
    if (km) return { label: capLabel(single[0]), km };
  }
  return null;
}
