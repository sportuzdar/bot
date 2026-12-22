import type { EventType, SportSource, SportType } from "../contract/crawler.js";
import { foldAscii, hasStem, hasToken } from "./sport.js";

const TEAM_SPORTS: SportType[] = ["hokej", "futbal", "tenis"];

/**
 * relay > fun_run > trail_race > race > omitted. A distance alone never makes
 * an event a race: rides, hikes and trainings keep `distances` but no type.
 */
export function detectEventType(input: {
  sportType?: SportType;
  sportSource?: SportSource;
  title: string;
  summary?: string | null;
}): EventType | undefined {
  // relay / fun_run: title only (a description mentioning relay teams or
  // charity must not flip the type). Race words may come from either.
  const t = foldAscii(input.title);
  const f = foldAscii(`${input.title} ${input.summary ?? ""}`);

  if (hasStem(t, "stafet") || hasToken(t, "relay")) return "relay";
  if (
    (hasStem(t, "charitativn") && hasStem(t, "beh")) ||
    t.includes("nesoutezni beh") ||
    t.includes("nesutazny beh") ||
    t.includes("fun run")
  ) {
    return "fun_run";
  }
  const team =
    input.sportType !== undefined && TEAM_SPORTS.includes(input.sportType);
  const raceWord =
    hasStem(f, "zavod") ||
    hasStem(f, "pretek") ||
    hasToken(f, "race") ||
    hasStem(f, "maraton") ||
    hasStem(f, "ultramaraton") ||
    hasStem(f, "pulmaraton") ||
    hasStem(f, "polmaraton") ||
    (!team &&
      (hasStem(f, "mistrovstvi") ||
        hasStem(f, "majstrovstv") ||
        hasStem(f, "pohar")));
  if (
    input.sportType === "trail" &&
    (raceWord ||
      input.sportSource === "structured" ||
      input.sportSource === "source_default")
  ) {
    return "trail_race";
  }
  return raceWord ? "race" : undefined;
}
