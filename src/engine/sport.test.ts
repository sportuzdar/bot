import assert from "node:assert/strict";
import test from "node:test";
import { classifySport, foldAscii, hasToken } from "./sport.js";

test("classifier table and false-positive guards", () => {
  const cases: {
    input: Parameters<typeof classifySport>[0];
    type: string;
    source?: string;
    detail?: string | null;
  }[] = [
    {
      input: {
        title: "Extraliga HC Škoda Plzeň",
        summary: null,
        venueName: null,
        structuredSports: [],
      },
      type: "hokej",
      source: "title",
    },
    {
      input: {
        title: "FK Baník friendlies",
        summary: null,
        venueName: null,
        structuredSports: [],
      },
      type: "other",
      source: "none",
    },
    {
      input: {
        title: "Běh na lyžích Krkonoše",
        summary: null,
        venueName: null,
        structuredSports: [],
      },
      type: "lyze",
      source: "title",
    },
    {
      input: {
        title: "Stolní tenis turnaj",
        summary: null,
        venueName: null,
        structuredSports: [],
      },
      type: "other",
      source: "title",
      detail: "stolny-tenis",
    },
    {
      input: {
        title: "Trail running Beskydy",
        summary: null,
        venueName: null,
        structuredSports: [],
      },
      type: "trail",
      source: "title",
    },
    {
      input: {
        title: "Cross-country skiing",
        summary: null,
        venueName: null,
        structuredSports: ["Cross-country skiing"],
      },
      type: "lyze",
      source: "structured",
    },
    {
      input: {
        title: "Event",
        summary: null,
        venueName: null,
        structuredSports: [],
        defaultSport: "lyze",
      },
      type: "lyze",
      source: "source_default",
    },
  ];

  for (const c of cases) {
    const out = classifySport(c.input);
    assert.equal(out.sportType, c.type, JSON.stringify(c.input.title));
    if (c.source) assert.equal(out.sportSource, c.source);
    if (c.detail !== undefined) assert.equal(out.sportDetail, c.detail);
  }

  assert.equal(hasToken("abc HC d", "hc"), true);
  assert.equal(hasToken("nachceni", "hc"), false);
  assert.ok(foldAscii("Příliš žluťoučký").includes("zlutoucky"));
});

test("classifier handles inflected stems and ordering", () => {
  const t = (title: string, type: string, detail?: string) => {
    const r = classifySport({
      title,
      summary: null,
      venueName: null,
      structuredSports: [],
    });
    assert.equal(r.sportType, type, title);
    if (detail !== undefined) assert.equal(r.sportDetail, detail, title);
  };
  t("Orientační běh Plzeň", "other", "oriento");
  t("Lyžování pro děti", "lyze");
  t("Triatlonový závod", "triathlon");
  t("Duatlon Domažlice", "triathlon", "duatlon");
  t("Plavání pro veřejnost", "swimming");
  t("Nesoutěžní běhání", "running");
  t("Půlmaraton Plzeň", "running");
  t("Tenisové kurty open", "tenis");
  t("Tenisky bazar", "other");
  t("Házená Plzeň", "other", "hazena");
  t("SK Slavia vs FK Jablonec", "other");
});

test("compound sports and structured labels do not mislead", () => {
  const c = (
    title: string,
    type: string,
    extra: Partial<Parameters<typeof classifySport>[0]> = {},
  ) =>
    assert.equal(
      classifySport({
        title,
        summary: null,
        venueName: null,
        structuredSports: [],
        ...extra,
      }).sportType,
      type,
      title,
    );
  c("Florbalová extraliga", "other");
  c("Pozemní hokej", "other");
  c("Stolní fotbal", "other");
  c("Mistrovství v běhu na lyžích", "lyze");
  c("Bike & Run Plzeň", "multisport");
  c("Run Plzeň 10 km", "running");
  c("Zimní stadion jarmark", "other");
  c("Večerní běh", "running", { structuredSports: ["atletika"] });
  c("Event", "other", { structuredSports: ["Water skiing"] });
  c("Event", "other", { structuredSports: ["motorbike"] });
  c("Zápas", "hokej", { venueName: "Zimní stadion" });
  c("Event", "other", { structuredSports: Array(10_000).fill("x") });
});
