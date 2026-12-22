# SportuZdar Bot

SportuZdar Bot is a zero-cost public event crawler for SportuZdar. It collects only public event facts—such as event names, dates, locations, sports, distances, organizer names, registration links, and source links—and sends candidates to a human review queue. Every published event links back to its source.

The bot never collects personal data, bypasses logins, accesses paywalled pages, evades anti-bot protections, or uses a headless browser or LLM. It respects `robots.txt`, strict per-source limits, and owner approval. Its user agent is `SportuZdarBot/1.0 (+https://sportuzdar.sk/bot)`.

For questions or opt-out requests, contact `bot@sportuzdar.sk`.

## Run locally

Requires Node.js 24 and pnpm 10.8.1.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm bot list
pnpm bot check-source example-disabled
pnpm bot run --dry-run
```

`bot run` automatically uses dry-run mode when `CRAWLER_INGEST_URL` or `CRAWLER_INGEST_TOKEN` is missing. Dry runs print JSON to stdout, or write it with `--out <file>`. Use `--source <id>` to select one registry entry.

## Source approval

Sources live as JSON files in `sources/`. New entries default to disabled. A source is runnable only when all four conditions hold: it is enabled, its tier is `green`, `approvedBy` is set, and `approvedAt` is set. Before approval, an owner reviews the source terms, robots policy, allowed hosts, adapter, and request limits. Contributors must never enable a source themselves.

Optional JSON-LD fields: `detailLinkPattern` and `maxDetailLinks` follow same-host detail links from list pages. `defaultCity` (1-80 chars) is used as the candidate city only when a page has no `addressLocality`; an extracted city always wins. Set it only for sources that cover a single city.

Optional enrichment fields: `defaultSport` (one of the crawler sport types) and `defaultSportDetail` (≤40 chars) apply when structured data (JSON-LD `sport`, iCal CATEGORIES) names no recognised sport; they take precedence over title/description keywords, so set them only for single-sport sources. `htmlFields` maps on-page labels to distance and price parsing on single-event detail pages (`distance`, `price` keys, each ≤40 chars), e.g. `Délka` and `Vstupné` on Plzeň sport detail pages.

The bot has no database credentials. Configured production runs send schema-versioned batches over HTTPS to the web application's crawler ingest endpoint with a bearer token; the receiver revalidates every candidate and places it in `pending_review`.

### Event type and distances

`eventType` is set only from words, never from a distance alone: `relay` (štafeta/relay in the title only), `fun_run` (charitatívny/nesoutěžní běh in the title only), `trail_race` (trail with a race word, or a structured/source-default trail sport), `race` (závod, preteky, race, maraton, mistrovství, pohár; not for hockey/football/tennis fixtures). Otherwise the key is omitted. `distanceKm` and `distances[].km` are capped at 999.999 (the receiver stores numeric(6,3)).
