import type { EventType, SportType } from "../contract/crawler.js";
import type { DistanceEntry } from "./distances.js";
import { foldAscii, hasStem, hasToken } from "./sport.js";

export function detectEventType(input: {
  sportType?: SportType;
  distances: DistanceEntry[];
  title: string;
}): EventType | undefined {
  const f = foldAscii(input.title);
  const hasDistance = input.distances.length > 0;

  if (hasStem(f, "stafet")) return "relay";
  if (
    (hasStem(f, "charitativn") && hasStem(f, "beh")) ||
    f.includes("nesoutezni beh") ||
    f.includes("nesutazny beh")
  ) {
    return "fun_run";
  }
  if (input.sportType === "trail" && hasDistance) return "trail_race";
  if (
    hasDistance ||
    hasStem(f, "zavod") ||
    hasStem(f, "pretek") ||
    hasToken(f, "race") ||
    hasStem(f, "maraton") ||
    hasStem(f, "pulmaraton") ||
    hasStem(f, "polmaraton")
  ) {
    return "race";
  }
  return undefined;
}
