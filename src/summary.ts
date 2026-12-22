/**
 * Per-source run summary: what each source fetched, parsed, rejected and
 * emitted, and (on a real run) what the receiver did with it. Printed to
 * stderr and, on GitHub Actions, appended to the job summary, so a silent
 * source (0 events, robots block, fetch error) is visible after every run.
 *
 * Only counts and the engine's short error codes are printed — never
 * candidate content, URLs with query strings, or tokens.
 */

import type { SourceReport } from "./engine/types.js";

export interface IngestTotals {
  batches: number;
  failedBatches: number;
  received: number;
  created: number;
  duplicate: number;
  rejected: number;
  lastFailureStatus?: number;
}

export interface SourceSummary {
  report: SourceReport;
  ingest?: IngestTotals;
}

export const MAX_ERRORS_SHOWN = 5;
const MAX_ERROR_LENGTH = 80;

export function emptyIngestTotals(): IngestTotals {
  return {
    batches: 0,
    failedBatches: 0,
    received: 0,
    created: 0,
    duplicate: 0,
    rejected: 0,
  };
}

/** Collapse repeated codes and strip anything that could break a table. */
export function summarizeErrors(errors: string[]): string {
  if (errors.length === 0) return "";
  const counts = new Map<string, number>();
  for (const raw of errors) {
    const code = raw
      .replace(/[^A-Za-z0-9:./@×+-]/g, " ")
      .trim()
      .slice(0, MAX_ERROR_LENGTH);
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  const parts = [...counts].map(([code, n]) =>
    n > 1 ? `${code} ×${n}` : code,
  );
  const shown = parts.slice(0, MAX_ERRORS_SHOWN);
  if (parts.length > shown.length)
    shown.push(`+${parts.length - shown.length} more`);
  return shown.join(", ");
}

function errorsCell(errors: string[]): string {
  const text = summarizeErrors(errors);
  return text ? `\`${text}\`` : "";
}

/** A source needs attention when it produced nothing or failed to deliver. */
export function needsAttention(row: SourceSummary): boolean {
  return (
    row.report.emitted === 0 ||
    row.report.stoppedBecause === "error" ||
    row.report.stoppedBecause === "robots" ||
    (row.ingest?.failedBatches ?? 0) > 0
  );
}

function ingestCell(row: SourceSummary): string {
  const ingest = row.ingest;
  if (!ingest) return "";
  const base = `${ingest.created} new, ${ingest.duplicate} dup, ${ingest.rejected} rej`;
  if (ingest.failedBatches === 0) return base;
  const status = ingest.lastFailureStatus
    ? ` (${ingest.lastFailureStatus})`
    : "";
  return `${base}, ${ingest.failedBatches}/${ingest.batches} batches failed${status}`;
}

function sportSummary(report: SourceReport): string {
  const counts = report.sportCounts;
  if (!counts || Object.keys(counts).length === 0) return "";
  const parts = Object.entries(counts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, n]) => `${k} ${n}`);
  const hints =
    report.notSportHintCandidates && report.notSportHintCandidates > 0
      ? `; notSportHints ${report.notSportHintCandidates}`
      : "";
  return `; sports ${parts.join(", ")}${hints}`;
}

export function formatSummaryText(
  rows: SourceSummary[],
  options: { dryRun: boolean },
): string {
  const lines = [
    `Run summary (${options.dryRun ? "dry run" : "sent"}), ${rows.length} source(s):`,
  ];
  for (const row of rows) {
    const r = row.report;
    const ingest = ingestCell(row);
    const errors = summarizeErrors(r.errors);
    lines.push(
      `${needsAttention(row) ? "!" : "-"} ${r.sourceId}: pages ${r.pagesFetched}, parsed ${r.candidatesParsed}, rejected ${r.rejected}, dup ${r.duplicates}, emitted ${r.emitted}, stop ${r.stoppedBecause}` +
        sportSummary(r) +
        (ingest ? `; ingest ${ingest}` : "") +
        (errors ? `; errors ${errors}` : ""),
    );
  }
  return `${lines.join("\n")}\n`;
}

function sportMarkdownCell(report: SourceReport): string {
  const text = sportSummary(report).replace(/^; sports /, "");
  return text ? `\`${text}\`` : "";
}

export function formatSummaryMarkdown(
  rows: SourceSummary[],
  options: { dryRun: boolean },
): string {
  const header = options.dryRun
    ? "| | Source | Pages | Parsed | Rejected | Dup | Emitted | Stop | Sports | Errors |\n|---|---|---|---|---|---|---|---|---|---|"
    : "| | Source | Pages | Parsed | Rejected | Dup | Emitted | Stop | Sports | Ingest | Errors |\n|---|---|---|---|---|---|---|---|---|---|---|";
  const body = rows.map((row) => {
    const r = row.report;
    const cells = [
      needsAttention(row) ? "⚠️" : "✅",
      `\`${r.sourceId}\``,
      r.pagesFetched,
      r.candidatesParsed,
      r.rejected,
      r.duplicates,
      r.emitted,
      r.stoppedBecause,
      sportMarkdownCell(r),
      ...(options.dryRun ? [] : [ingestCell(row)]),
      // Inline code: no links, emphasis or HTML in the public job summary.
      errorsCell(r.errors),
    ];
    return `| ${cells.join(" | ")} |`;
  });
  const emitted = rows.reduce((sum, row) => sum + row.report.emitted, 0);
  const created = rows.reduce(
    (sum, row) => sum + (row.ingest?.created ?? 0),
    0,
  );
  const failed = rows.reduce(
    (sum, row) => sum + (row.ingest?.failedBatches ?? 0),
    0,
  );
  const total = options.dryRun
    ? `**Dry run:** ${emitted} candidates from ${rows.length} source(s), nothing sent.`
    : `**Sent:** ${emitted} candidates from ${rows.length} source(s), ${created} new submissions${failed ? `, ${failed} batch(es) failed` : ""}.`;
  return `### Crawl summary\n\n${total}\n\n${header}\n${body.join("\n")}\n`;
}
