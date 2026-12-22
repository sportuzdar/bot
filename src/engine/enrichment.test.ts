import assert from "node:assert/strict";
import test from "node:test";
import { crawlerIngestRequestSchema } from "../contract/crawler.js";
import { buildBatches } from "./batch.js";
import { parseIcalEvents } from "./ical.js";
import { parseJsonLdEvents } from "./jsonld.js";
import { cleanSummary, cleanTitle } from "./sanitize.js";
import type { CandidateEvent } from "./types.js";

const URL_PLZEN = "https://akce.plzen.eu/akce/hokej/";
const URL_CYCLING = "https://akce.plzen.eu/akce/cyklomas/";
const URL_LECTURE = "https://akce.plzen.eu/akce/bezpecnost/";

function doc(body: string, url: string) {
  return { url, contentType: "text/html", body };
}

const htmlFields = { distance: "Délka", price: "Vstupné" };

test("Plzeň hockey JSON-LD: hokej from title and venue, no city without default", () => {
  const body = `<html><script type="application/ld+json">
{"@type":"SportsEvent","name":"Hokejový zápas","startDate":"2027-01-15T18:00:00+01:00",
 "url":"${URL_PLZEN}",
 "location":{"@type":"Place","name":"Zimní stadion Plzeň","address":{"@type":"PostalAddress","streetAddress":"Štefánikovo náměstí"}}}
</script></html>`;
  const [e] = parseJsonLdEvents(doc(body, URL_PLZEN), {
    defaultCity: "Plzeň",
    htmlFields,
  });
  assert.equal(e.sportType, "hokej");
  assert.equal(e.detection?.sportSource, "title");
  assert.equal(e.city, "Plzeň");
  assert.ok(e.venueName?.includes("stadion"));
});

test("Plzeň cycling detail: Délka and Vstupné html fields", () => {
  const body = `<html><head><meta property="og:description" content="Vyrazte na kole"></head>
<script type="application/ld+json">
{"@type":"SportsEvent","name":"Cyklomas Plzeň","startDate":"2027-06-01T09:00:00+01:00","url":"${URL_CYCLING}",
 "location":{"@type":"Place","name":"Plzeň","address":{"addressCountry":"CZ"}}}
</script>
<div>Délka: 30-40 km</div><div>Vstupné: Zdarma</div></html>`;
  const [e] = parseJsonLdEvents(doc(body, URL_CYCLING), {
    defaultCity: "Plzeň",
    htmlFields,
  });
  assert.equal(e.sportType, "cycling");
  assert.equal(e.distanceKm, 40);
  assert.equal(e.eventType, undefined);
  assert.equal(e.distances?.[0]?.km, 40);
  assert.equal(e.price?.amount, 0);
  assert.equal(e.price?.note, "Zdarma");
});

test("Plzeň lecture: no_sport_signal and no_venue", () => {
  const body = `<html><script type="application/ld+json">
{"@type":"Event","name":"Bezpečnost vašich dětí na internetu",
 "startDate":"2027-02-10T17:00:00+01:00","url":"${URL_LECTURE}",
 "location":{"@type":"Place","address":{"addressCountry":"CZ"}}}
</script></html>`;
  const [e] = parseJsonLdEvents(doc(body, URL_LECTURE), {
    defaultCity: "Plzeň",
    htmlFields,
  });
  assert.equal(e.sportType, "other");
  assert.ok(e.detection?.notSportHints?.includes("no_sport_signal"));
  assert.ok(e.detection?.notSportHints?.includes("no_venue"));
});

test("Košice iCal: CATEGORIES and ATTACH image", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:kosice-beh-1",
    "SUMMARY:Večerný beh",
    "DTSTART:20270601T170000Z",
    "CATEGORIES:atletika,beh",
    "ATTACH:https://www.sportkosice.sk/img/beh.jpg",
    "LOCATION:Košice",
    "URL:https://www.sportkosice.sk/podujatie/beh/",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");
  const [e] = parseIcalEvents({
    url: "https://www.sportkosice.sk/podujatie/?ical=1",
    contentType: "text/calendar",
    body: ics,
  });
  assert.equal(e.sportType, "running");
  assert.equal(e.detection?.sportSource, "structured");
  assert.equal(e.imageUrl, "https://www.sportkosice.sk/img/beh.jpg");
});

test("Krkonošská 70: lyže, subEvents, offers", () => {
  const body = `<script type="application/ld+json">
{"@type":"SportsEvent","name":"Krkonošská 70","description":"Závod v běhu na lyžích","sport":"Cross-country skiing",
 "startDate":"2027-01-23T08:00:00+01:00","url":"https://www.krkonosska70.cz/",
 "subEvent":[{"name":"70 Km"},{"name":"50 Km"},{"name":"25 Km"}],
 "offers":{"price":"0","priceCurrency":"CZK","url":"https://www.krkonosska70.cz/prihlaska/"},
 "location":{"name":"Špindlerův Mlýn","address":{"addressLocality":"Špindlerův Mlýn","addressCountry":"CZ"}}}
</script>`;
  const [e] = parseJsonLdEvents(doc(body, "https://www.krkonosska70.cz/"), {
    defaultSport: "lyze",
  });
  assert.equal(e.sportType, "lyze");
  assert.equal(e.detection?.sportSource, "structured");
  assert.equal(e.distances?.length, 3);
  assert.equal(e.distanceKm, 70);
  assert.equal(e.eventType, "race");
  assert.equal(e.registrationUrl, "https://www.krkonosska70.cz/prihlaska/");
});

test("Beskydská sedmička: @graph organizer @id and CZK price", () => {
  const body = `<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[
 {"@id":"https://www.beskydskasedmicka.cz/#org","@type":"Organization","name":"IMOS Sport"},
 {"@type":"SportsEvent","name":"Beskydská sedmička","sport":"Trailrunning",
  "startDate":"2027-08-27T06:00:00+01:00","url":"https://www.beskydskasedmicka.cz/",
  "organizer":{"@id":"https://www.beskydskasedmicka.cz/#org"},
  "offers":{"price":3490,"priceCurrency":"CZK"},
  "location":{"name":"Třinec","address":{"addressLocality":"Třinec","addressCountry":"CZ"}}}
]}</script>`;
  const [e] = parseJsonLdEvents(
    doc(body, "https://www.beskydskasedmicka.cz/"),
    { defaultSport: "trail" },
  );
  assert.equal(e.sportType, "trail");
  assert.equal(e.organizerName, "IMOS Sport");
  assert.equal(e.price?.amount, 3490);
  assert.equal(e.price?.currency, "CZK");
  assert.equal(e.eventType, "trail_race");
});

test("cleanTitle/cleanSummary decode double-escaped HTML", () => {
  assert.equal(cleanTitle("&lt;p&gt;Titulek&lt;/p&gt;"), "Titulek");
  assert.equal(
    cleanSummary("Popis&nbsp;s &amp;lt;b&amp;gt;tučně&amp;lt;/b&amp;gt;"),
    "Popis s tučně",
  );
});

test("dry-run batch validates against crawler ingest schema", () => {
  const candidate: CandidateEvent = {
    kind: "event",
    externalKey: "x",
    title: "Trail 21 km",
    startDate: "2027-05-01T08:00:00.000Z",
    endDate: null,
    city: "Ostrava",
    countryCode: "CZ",
    venueName: "Kopce",
    organizerName: null,
    eventUrl: "https://example.cz/t",
    registrationUrl: null,
    summary: "Závod 21 km",
    latitude: null,
    longitude: null,
    sportType: "trail",
    eventType: "trail_race",
    distanceKm: 21,
    distances: [{ label: "21 km", km: 21 }],
    detection: {
      sportDetail: null,
      sportSource: "title",
      confidence: "medium",
    },
  };
  const [batch] = buildBatches(
    { id: "cz-example", name: "Example" },
    [candidate],
    "2026-11-25T12:00:00.000Z",
  );
  assert.ok(crawlerIngestRequestSchema.safeParse(batch).success);
});

test("price field only reads a leading amount; relay beats distance race", async () => {
  const { parseHtmlPriceField } = await import("./html-page.js");
  assert.equal(parseHtmlPriceField("Zdarma pro děti do 6 let")?.amount, null);
  assert.deepEqual(parseHtmlPriceField("150 Kč")?.currency, "CZK");
  const { detectEventType } = await import("./event-type.js");
  assert.equal(
    detectEventType({ sportType: "running", title: "Štafeta 4x5 km" }),
    "relay",
  );
});

test("distances, event types, prices and html fields on awkward input", async () => {
  const { extractDistancesFromText } = await import("./distances.js");
  const { detectEventType } = await import("./event-type.js");
  const { parseHtmlPriceField, extractHtmlLabelledFields } =
    await import("./html-page.js");
  assert.deepEqual(
    extractDistancesFromText(["Maraton a půlmaraton"], "running").map(
      (d) => d.km,
    ),
    [42.2, 21.1],
  );
  assert.equal(extractDistancesFromText(["Rychlost 30 km/h"]).length, 0);
  assert.equal(detectEventType({ title: "Charitativní běh" }), "fun_run");
  assert.equal(detectEventType({ title: "Závody" }), "race");
  assert.equal(parseHtmlPriceField("1 200 Kč")?.amount, 1200);
  assert.equal(parseHtmlPriceField("1 200 Kč")?.currency, "CZK");
  assert.equal(parseHtmlPriceField("3 490,- Kč")?.amount, 3490);
  const f = extractHtmlLabelledFields(
    "<p>Délka: 90 minut</p><table><tr><th>Délka</th><td>10 km</td></tr></table><b>Vstupné:</b> 150 Kč",
    { distance: "Délka", price: "Vstupné" },
  );
  assert.equal(f.distanceText, "10 km");
  assert.equal(f.priceText, "150 Kč");
  const hostile = "<".repeat(200_000) + "Délka: ".repeat(50_000);
  const t0 = Date.now();
  extractHtmlLabelledFields(hostile, { distance: "Délka", price: "Vstupné" });
  assert.ok(Date.now() - t0 < 1500);
});

test("imageUrl pointing at a private host is dropped", () => {
  const body = `<script type="application/ld+json">{"@type":"Event","name":"Běh","startDate":"2027-06-01T09:00:00+02:00","url":"https://x.example/a","image":"https://127.0.0.1/a.jpg"}</script>`;
  const [e] = parseJsonLdEvents(doc(body, "https://x.example/"));
  assert.equal(e.imageUrl, undefined);
});

test("eventType: a distance alone never makes a race", async () => {
  const { detectEventType } = await import("./event-type.js");
  const { parseIcalEvents: ical } = await import("./ical.js");
  const t = (title: string, sportType: string, want: string | undefined) =>
    assert.equal(
      detectEventType({ title, sportType: sportType as "running" }),
      want,
      title,
    );
  t("Půlmaraton Plzeň 21 km", "running", "race");
  t("Novoroční pochod 15 km", "other", undefined);
  t("Cyklistická vyjížďka 30-40 km", "cycling", undefined);
  t("HC Škoda Plzeň - HC Sparta Praha", "hokej", undefined);
  t("Pohár města", "hokej", undefined);
  t("Pohár města 10 km", "running", "race");
  t("Mistrovství ČR v běhu", "running", "race");
  t("Ultramaraton Beskydy", "trail", "trail_race");
  t("Horský běh 30 km", "trail", undefined);
  const [e] = ical({
    url: "https://www.sportkosice.sk/podujatie/?ical=1",
    contentType: "text/calendar",
    body: "BEGIN:VEVENT\nUID:m1\nSUMMARY:Charitatívny Mikulášsky beh\nDTSTART:20270601T170000Z\nURL:https://www.sportkosice.sk/podujatie/m/\nEND:VEVENT",
  });
  assert.equal(e.eventType, "fun_run");
  const big = "Ride 1500 km 999 km";
  const { extractDistancesFromText } = await import("./distances.js");
  assert.deepEqual(
    extractDistancesFromText([big]).map((d) => d.km),
    [999],
  );
});

test("relay and fun_run come from the title only", async () => {
  const { detectEventType } = await import("./event-type.js");
  assert.equal(
    detectEventType({
      sportType: "trail",
      sportSource: "structured",
      title: "IMOS Beskydská sedmička 2027 (18. ročník)",
      summary: "Ultratrailový závod jednotlivců a dvoučlenných štafet",
    }),
    "trail_race",
  );
  assert.equal(
    detectEventType({ sportType: "running", title: "Štafetový běh Plzní" }),
    "relay",
  );
  assert.equal(
    detectEventType({
      sportType: "running",
      title: "Podzimní běh",
      summary: "Charitativní běh pro děti",
    }),
    undefined,
  );
});
