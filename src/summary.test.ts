import assert from "node:assert/strict";
import test from "node:test";
import type { SourceReport } from "./engine/types.js";
import {
  emptyIngestTotals,
  formatSummaryMarkdown,
  formatSummaryText,
  needsAttention,
  summarizeErrors,
} from "./summary.js";

function report(overrides: Partial<SourceReport> = {}): SourceReport {
  return {
    sourceId: "cz-example",
    pagesFetched: 3,
    candidatesParsed: 5,
    rejected: 1,
    duplicates: 0,
    emitted: 4,
    errors: [],
    stoppedBecause: "done",
    sportCounts: { running: 2, hokej: 2 },
    notSportHintCandidates: 1,
    ...overrides,
  };
}

test("summarizeErrors collapses repeats, strips table breakers and caps the list", () => {
  assert.equal(summarizeErrors([]), "");
  assert.equal(
    summarizeErrors(["fetch:timeout", "fetch:timeout", "a|b\nc"]),
    "fetch:timeout ×2, a b c",
  );
  const many = Array.from({ length: 8 }, (_, i) => `code-${i}`);
  assert.equal(
    summarizeErrors(many),
    "code-0, code-1, code-2, code-3, code-4, +3 more",
  );
  assert.equal(summarizeErrors(["x".repeat(200)]).length, 80);
  assert.equal(
    summarizeErrors(["robots-disallow:/[x](https://evil)*_~&"]),
    "robots-disallow:/ x  https://evil",
  );
});

test("needsAttention flags silent, blocked, failed and undelivered sources", () => {
  assert.equal(needsAttention({ report: report() }), false);
  assert.equal(needsAttention({ report: report({ emitted: 0 }) }), true);
  assert.equal(
    needsAttention({ report: report({ stoppedBecause: "robots" }) }),
    true,
  );
  assert.equal(
    needsAttention({ report: report({ stoppedBecause: "error" }) }),
    true,
  );
  assert.equal(
    needsAttention({
      report: report(),
      ingest: { ...emptyIngestTotals(), batches: 1, failedBatches: 1 },
    }),
    true,
  );
});

test("text summary lists every source with counts and ingest results", () => {
  const text = formatSummaryText(
    [
      {
        report: report(),
        ingest: {
          ...emptyIngestTotals(),
          batches: 1,
          received: 4,
          created: 3,
          duplicate: 1,
        },
      },
      {
        report: report({
          sourceId: "sk-silent",
          emitted: 0,
          candidatesParsed: 0,
          stoppedBecause: "error",
          errors: ["fetch:http:403"],
        }),
        ingest: emptyIngestTotals(),
      },
    ],
    { dryRun: false },
  );
  assert.match(text, /^Run summary \(sent\), 2 source\(s\):/);
  assert.match(
    text,
    /- cz-example: pages 3, parsed 5, rejected 1, dup 0, emitted 4, stop done; sports hokej 2, running 2; notSportHints 1; ingest 3 new, 1 dup, 0 rej/,
  );
  assert.match(text, /! sk-silent: .*stop error; .*errors fetch:http:403/);
});

test("markdown summary reports failed batches and dry runs", () => {
  const sent = formatSummaryMarkdown(
    [
      {
        report: report(),
        ingest: {
          ...emptyIngestTotals(),
          batches: 2,
          failedBatches: 2,
          lastFailureStatus: 401,
        },
      },
    ],
    { dryRun: false },
  );
  assert.match(sent, /\*\*Sent:\*\* 4 candidates from 1 source\(s\), 0 new/);
  assert.match(sent, /⚠️ \| `cz-example`/);
  assert.match(sent, /2\/2 batches failed \(401\)/);
  assert.match(sent, /0 new submissions, 2 batch\(es\) failed\./);
  const withError = formatSummaryMarkdown(
    [{ report: report({ errors: ["fetch:timeout"] }) }],
    { dryRun: true },
  );
  assert.match(withError, /\| `fetch:timeout` \|$/m);

  const dry = formatSummaryMarkdown([{ report: report() }], { dryRun: true });
  assert.match(dry, /\*\*Dry run:\*\* 4 candidates .* nothing sent\./);
  assert.doesNotMatch(dry, /Ingest/);
});
