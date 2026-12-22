/**
 * Deterministic sport classifier (CZ + SK + EN). Accent-folded, word-boundary
 * keyword matching; specific rules before generic. No network, no LLM.
 */

import {
  type SportConfidence,
  type SportSource,
  type SportType,
} from "../contract/crawler.js";

export type { SportType, SportSource, SportConfidence };

export type NotSportHint =
  "no_sport_signal" | "lecture_or_party_word" | "long_date_range" | "no_venue";

export interface SportClassification {
  sportType: SportType;
  sportDetail: string | null;
  sportSource: SportSource;
  confidence: SportConfidence;
}

export interface ClassifySportInput {
  title: string;
  summary: string | null;
  venueName: string | null;
  structuredSports: string[];
  defaultSport?: SportType;
  defaultSportDetail?: string | null;
}

export function foldAscii(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Prefix stem at a token boundary (e.g. hokej in hokejový). */
export function hasStem(haystack: string, stem: string): boolean {
  if (!stem) return false;
  const h = foldAscii(haystack);
  const s = foldAscii(stem);
  let i = 0;
  while ((i = h.indexOf(s, i)) >= 0) {
    const before = i === 0 || !/[a-z0-9]/.test(h[i - 1]!);
    if (before) return true;
    i += 1;
  }
  return false;
}

/** Whole-token match on accent-folded text. */
export function hasToken(haystack: string, token: string): boolean {
  if (!token) return false;
  const h = foldAscii(haystack);
  const t = foldAscii(token);
  let i = 0;
  while ((i = h.indexOf(t, i)) >= 0) {
    const before = i === 0 || !/[a-z0-9]/.test(h[i - 1]!);
    const after =
      i + t.length >= h.length || !/[a-z0-9]/.test(h[i + t.length]!);
    if (before && after) return true;
    i += 1;
  }
  return false;
}

function hasAnyToken(hay: string, tokens: string[]): boolean {
  return tokens.some((t) => hasToken(hay, t));
}

function mapStructuredSport(raw: string): SportClassification | null {
  const f = foldAscii(raw);
  if (
    f.includes("cross-country") ||
    f.includes("cross country") ||
    hasStem(f, "bezky") ||
    hasStem(f, "bezkar") ||
    f.includes("beh na lyz") ||
    hasStem(f, "langlauf") ||
    hasStem(f, "skialp") ||
    hasStem(f, "lyzov") ||
    hasStem(f, "lyzar")
  ) {
    if (f.includes("trail") && !f.includes("cross")) return null;
    return {
      sportType: "lyze",
      sportDetail: raw.trim().slice(0, 40) || null,
      sportSource: "structured",
      confidence: "high",
    };
  }
  if (
    f.includes("trailrunning") ||
    f.includes("trail running") ||
    f === "trail"
  ) {
    return {
      sportType: "trail",
      sportDetail: raw.trim().slice(0, 40) || null,
      sportSource: "structured",
      confidence: "high",
    };
  }
  if (
    f.includes("pozemni") ||
    f.includes("pozemny") ||
    f.includes("field hockey")
  ) {
    return {
      sportType: "other",
      sportDetail: "pozemny-hokej",
      sportSource: "structured",
      confidence: "high",
    };
  }
  const table: {
    keys: string[];
    type: SportType;
    detail?: string;
    exact?: boolean;
  }[] = [
    { keys: ["hokej", "hockey", "ice hockey"], type: "hokej" },
    {
      keys: ["fotbal", "futbal", "football", "futsal", "soccer"],
      type: "futbal",
    },
    { keys: ["tennis", "tenis"], type: "tenis" },
    { keys: ["cyklist", "cycling", "bicycle", "bike"], type: "cycling" },
    { keys: ["plavan", "plavec", "swimming", "swim"], type: "swimming" },
    {
      keys: ["triatlon", "triathlon", "duatlon", "aquathlon"],
      type: "triathlon",
    },
    {
      keys: ["beh", "behu", "behy", "running", "run", "bezecky"],
      type: "running",
      exact: true,
    },
    { keys: ["atletika", "athletics"], type: "other", detail: "atletika" },
  ];
  for (const row of table) {
    if (row.keys.some((k) => (row.exact ? hasToken(f, k) : hasStem(f, k)))) {
      return {
        sportType: row.type,
        sportDetail: row.detail ?? (raw.trim().slice(0, 40) || null),
        sportSource: "structured",
        confidence: "high",
      };
    }
  }
  return null;
}

type Rule = {
  type: SportType;
  detail?: string;
  test: (f: string) => boolean;
};

const KEYWORD_RULES: Rule[] = (() => {
  return [
    {
      type: "other",
      detail: "pozemny-hokej",
      test: (f) =>
        f.includes("pozemni hokej") ||
        f.includes("pozemny hokej") ||
        hasStem(f, "hokejbal"),
    },
    {
      type: "other",
      detail: "stolny-futbal",
      test: (f) =>
        f.includes("stolni fotbal") ||
        f.includes("stolny futbal") ||
        f.includes("fotbalovy golf") ||
        hasStem(f, "fotbalek"),
    },
    {
      type: "multisport",
      test: (f) =>
        (hasToken(f, "bike") || hasStem(f, "cyklo")) &&
        (hasToken(f, "run") || hasToken(f, "beh")),
    },
    {
      type: "other",
      detail: "florbal",
      test: (f) => hasStem(f, "florbal") || hasToken(f, "fbc"),
    },
    {
      type: "other",
      detail: "stolny-tenis",
      test: (f) =>
        f.includes("stolny tenis") ||
        f.includes("stolni tenis") ||
        f.includes("table tennis") ||
        hasToken(f, "ping pong"),
    },
    {
      type: "lyze",
      test: (f) =>
        hasAnyToken(f, [
          "beh na lyzich",
          "behu na lyzich",
          "behy na lyzich",
          "behem na lyzich",
          "cross-country skiing",
          "cross country skiing",
          "bezky",
          "langlauf",
        ]) ||
        hasStem(f, "bezkarsk") ||
        hasStem(f, "lyzov") ||
        hasStem(f, "lyzar") ||
        hasStem(f, "skialp") ||
        (hasToken(f, "lyze") && !f.includes("nanecisto")),
    },
    {
      type: "trail",
      test: (f) =>
        hasAnyToken(f, [
          "trailrunning",
          "trail running",
          "ultratrail",
          "horsky beh",
          "itra",
          "utmb",
        ]) ||
        (hasToken(f, "trail") && !hasToken(f, "trail run workshop")),
    },
    {
      type: "triathlon",
      detail: "duatlon",
      test: (f) => hasStem(f, "duatlon") || hasStem(f, "duathlon"),
    },
    {
      type: "triathlon",
      detail: "aquathlon",
      test: (f) => hasStem(f, "aquathlon"),
    },
    {
      type: "triathlon",
      test: (f) => hasStem(f, "triatlon") || hasStem(f, "triathlon"),
    },
    {
      type: "hokej",
      test: (f) =>
        hasToken(f, "hc") ||
        hasStem(f, "hokej") ||
        hasAnyToken(f, ["hockey", "extraliga"]),
    },
    {
      type: "futbal",
      test: (f) =>
        hasStem(f, "fotbal") || hasStem(f, "futbal") || hasStem(f, "futsal"),
    },
    {
      type: "tenis",
      test: (f) =>
        hasAnyToken(f, ["tenis", "tenisu", "tenisovy", "tennis"]) ||
        hasStem(f, "tenisov"),
    },
    {
      type: "cycling",
      test: (f) =>
        hasStem(f, "cyklo") ||
        hasStem(f, "cyklist") ||
        hasAnyToken(f, ["vyjizdka", "mtb", "gravel", "bike", "bicycle"]),
    },
    {
      type: "swimming",
      test: (f) =>
        hasStem(f, "plavan") ||
        hasStem(f, "plavec") ||
        hasAnyToken(f, ["swimming"]),
    },
    {
      type: "other",
      detail: "oriento",
      test: (f) =>
        hasAnyToken(f, ["orientacni beh", "orientacniho behu", "orienteering"]),
    },
    {
      type: "running",
      test: (f) =>
        hasAnyToken(f, [
          "kardiobeh",
          "running",
          "fun run",
          "beh",
          "behu",
          "behy",
          "behani",
          "behej",
          "run",
        ]) ||
        hasStem(f, "pulmaraton") ||
        hasStem(f, "polmaraton") ||
        hasStem(f, "maraton") ||
        hasStem(f, "bezeck"),
    },
    {
      type: "other",
      detail: "hazena",
      test: (f) =>
        hasStem(f, "hazen") || hasStem(f, "hazan") || hasToken(f, "dhc"),
    },
    {
      type: "other",
      detail: "basketbal",
      test: (f) => hasStem(f, "basketbal"),
    },
    {
      type: "other",
      detail: "volejbal",
      test: (f) => hasStem(f, "volejbal"),
    },
    {
      type: "other",
      detail: "atletika",
      test: (f) => hasStem(f, "atletik"),
    },
    {
      type: "other",
      detail: "brusleni",
      test: (f) => hasStem(f, "brusl") || hasStem(f, "kluzist"),
    },
    {
      type: "other",
      detail: "turistika",
      test: (f) => hasStem(f, "turistik") || hasStem(f, "pochod"),
    },
    {
      type: "other",
      detail: "box",
      test: (f) =>
        hasAnyToken(f, ["box", "judo", "karate"]) || hasStem(f, "boxer"),
    },
    {
      type: "other",
      detail: "golf",
      test: (f) => hasToken(f, "golf") || hasStem(f, "minigolf"),
    },
    {
      type: "other",
      detail: "nordic-walking",
      test: (f) => f.includes("nordic walking"),
    },
    {
      type: "other",
      detail: "squash-badminton",
      test: (f) => hasAnyToken(f, ["squash", "badminton"]),
    },
    {
      type: "other",
      detail: "krasobruslenie",
      test: (f) => hasStem(f, "krasobrusl") || hasToken(f, "skate"),
    },
    {
      type: "other",
      detail: "gymnastika",
      test: (f) => hasStem(f, "gymnastik") || hasToken(f, "jumping"),
    },
  ];
})();

function matchKeywordRules(text: string): SportClassification | null {
  const f = foldAscii(text);
  for (const rule of KEYWORD_RULES) {
    if (rule.test(f)) {
      return {
        sportType: rule.type,
        sportDetail: rule.detail ?? null,
        sportSource: "title",
        confidence: "medium",
      };
    }
  }
  return null;
}

function matchKeywordRulesLow(text: string): SportClassification | null {
  const f = foldAscii(text);
  for (const rule of KEYWORD_RULES) {
    if (rule.test(f)) {
      return {
        sportType: rule.type,
        sportDetail: rule.detail ?? null,
        sportSource: "description",
        confidence: "low",
      };
    }
  }
  return null;
}

export function classifySport(input: ClassifySportInput): SportClassification {
  let structuredOther: SportClassification | null = null;
  for (const raw of input.structuredSports.slice(0, 10)) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    if (raw.length > 120) continue;
    const mapped = mapStructuredSport(raw);
    if (!mapped) continue;
    if (mapped.sportType !== "other") return mapped;
    structuredOther ??= mapped;
  }
  if (structuredOther) {
    // A generic structured label (atletika) must not hide a specific title.
    const t = matchKeywordRules(input.title);
    if (t && t.sportType !== "other") return t;
    return structuredOther;
  }

  if (input.defaultSport) {
    return {
      sportType: input.defaultSport,
      sportDetail: input.defaultSportDetail?.trim().slice(0, 40) ?? null,
      sportSource: "source_default",
      confidence: "high",
    };
  }

  const titleHit = matchKeywordRules(input.title);
  if (titleHit) {
    return { ...titleHit, sportSource: "title", confidence: "medium" };
  }

  if (input.venueName && hasToken(input.venueName, "zimni stadion")) {
    return {
      sportType: "hokej",
      sportDetail: null,
      sportSource: "venue",
      confidence: "low",
    };
  }
  if (input.venueName) {
    const hit = matchKeywordRulesLow(input.venueName);
    if (hit) return { ...hit, sportSource: "venue", confidence: "low" };
  }
  if (input.summary) {
    const hit = matchKeywordRulesLow(input.summary);
    if (hit) return { ...hit, sportSource: "description", confidence: "low" };
  }

  return {
    sportType: "other",
    sportDetail: null,
    sportSource: "none",
    confidence: "low",
  };
}

const LECTURE_WORDS = [
  "prednaska",
  "prednasky",
  "beseda",
  "party",
  "kurz",
  "kurzy",
  "lekce",
  "workshop",
  "koncert",
  "bazar",
];

export function collectNotSportHints(input: {
  title: string;
  venueName: string | null;
  startDate: string;
  endDate: string | null;
  classification: SportClassification;
}): NotSportHint[] {
  const hints: NotSportHint[] = [];
  const titleF = foldAscii(input.title);
  if (
    input.classification.sportSource === "none" &&
    input.classification.sportType === "other"
  ) {
    hints.push("no_sport_signal");
  }
  if (LECTURE_WORDS.some((w) => hasToken(titleF, foldAscii(w)))) {
    hints.push("lecture_or_party_word");
  }
  if (input.endDate) {
    const span = Date.parse(input.endDate) - Date.parse(input.startDate);
    if (Number.isFinite(span) && span > 7 * 86_400_000) {
      hints.push("long_date_range");
    }
  }
  if (!input.venueName?.trim()) {
    hints.push("no_venue");
  }
  return hints.slice(0, 5);
}
