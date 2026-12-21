import assert from "node:assert/strict";
import test from "node:test";
import {
  isSourceEligible,
  sourceDefinitionSchema,
  toEngineSource,
} from "./sources.js";

const approved = {
  id: "example",
  name: "Example",
  country: "SK",
  tier: "green",
  adapter: "ical",
  startUrls: ["https://example.org/events.ics"],
  allowedHosts: ["example.org"],
  maxPages: 5,
  minDelayMs: 2000,
  termsUrl: "https://example.org/terms",
  termsCheckedAt: "2026-11-01",
  robotsCheckedAt: "2026-11-01",
  approvedBy: "owner",
  approvedAt: "2026-11-02T12:00:00Z",
  enabled: true,
  notes: "Synthetic",
} as const;

test("only enabled, approved green sources are eligible", () => {
  assert.equal(isSourceEligible(sourceDefinitionSchema.parse(approved)), true);
  assert.equal(
    isSourceEligible(
      sourceDefinitionSchema.parse({ ...approved, enabled: false }),
    ),
    false,
  );
  assert.equal(
    isSourceEligible(
      sourceDefinitionSchema.parse({ ...approved, approvedBy: null }),
    ),
    false,
  );
  assert.equal(
    isSourceEligible(
      sourceDefinitionSchema.parse({ ...approved, approvedAt: null }),
    ),
    false,
  );
  assert.equal(
    isSourceEligible(
      sourceDefinitionSchema.parse({ ...approved, tier: "amber" }),
    ),
    false,
  );
});

test("enabled defaults to false", () => {
  const { enabled: _, ...withoutEnabled } = approved;
  assert.equal(sourceDefinitionSchema.parse(withoutEnabled).enabled, false);
});

test("detailLinkPattern must be a valid, bounded regex", () => {
  assert.equal(
    sourceDefinitionSchema.safeParse({
      ...approved,
      adapter: "jsonld",
      detailLinkPattern: "/podujatie/[a-z0-9-]+/?$",
      maxDetailLinks: 30,
    }).success,
    true,
  );
  assert.equal(
    sourceDefinitionSchema.safeParse({ ...approved, detailLinkPattern: "(" })
      .success,
    false,
  );
  assert.equal(
    sourceDefinitionSchema.safeParse({ ...approved, maxDetailLinks: 101 })
      .success,
    false,
  );
});

test("defaultCity is optional, trimmed, and bounded to 1-80 chars", () => {
  const base = { ...approved, adapter: "jsonld" } as const;
  assert.equal(sourceDefinitionSchema.parse(base).defaultCity, undefined);
  assert.equal(
    sourceDefinitionSchema.parse({ ...base, defaultCity: "  Plzeň " })
      .defaultCity,
    "Plzeň",
  );
  for (const bad of ["", "   ", "x".repeat(81)]) {
    assert.equal(
      sourceDefinitionSchema.safeParse({ ...base, defaultCity: bad }).success,
      false,
      JSON.stringify(bad),
    );
  }
  assert.equal(
    sourceDefinitionSchema.safeParse({ ...base, defaultCity: "x".repeat(80) })
      .success,
    true,
  );
});

test("toEngineSource passes defaultCity to the JSON-LD adapter", () => {
  const source = sourceDefinitionSchema.parse({
    ...approved,
    adapter: "jsonld",
    defaultCity: "Plzeň",
  });
  const adapter = toEngineSource(source).adapter;
  const html = `<script type="application/ld+json">{"@type":"SportsEvent","name":"A","startDate":"2027-01-15T18:00:00+01:00","url":"https://example.org/a/","location":{"@type":"Place","name":"V","address":{"@type":"PostalAddress","streetAddress":"Ulice 1"}}}</script>`;
  const [e] = adapter.parse({
    url: "https://example.org/a/",
    contentType: "text/html",
    body: html,
  }) as { city: string | null }[];
  assert.equal(e.city, "Plzeň");
});
