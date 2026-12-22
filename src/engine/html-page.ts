/**
 * Lightweight HTML scans for single-event detail pages (linear, capped).
 */

import { parseDistanceRangeKm } from "./distances.js";
import { cleanSummary, cleanUrl } from "./sanitize.js";

const MAX_SCAN = 120_000;

function capped(html: string): string {
  return html.length > MAX_SCAN ? html.slice(0, MAX_SCAN) : html;
}

function metaContent(html: string, prop: string): string | null {
  const lower = html.toLowerCase();
  const p = prop.toLowerCase();
  const needles = [`property="${p}"`, `property='${p}'`];
  for (const needle of needles) {
    let pos = 0;
    while (pos < lower.length) {
      const idx = lower.indexOf(needle, pos);
      if (idx < 0) break;
      const tagStart = lower.lastIndexOf("<meta", idx);
      if (tagStart < 0 || idx - tagStart > 400) {
        pos = idx + 1;
        continue;
      }
      const tagEnd = lower.indexOf(">", idx);
      if (tagEnd < 0) break;
      const chunk = html.slice(tagStart, tagEnd + 1);
      const cm =
        /\bcontent\s*=\s*["']([^"']{0,2000})["']/i.exec(chunk) ??
        /\bcontent\s*=\s*([^\s>]{1,500})/i.exec(chunk);
      if (cm?.[1]) return cm[1]!.trim();
      pos = tagEnd + 1;
    }
  }
  return null;
}

function metaName(html: string, name: string): string | null {
  const lower = html.toLowerCase();
  const n = name.toLowerCase();
  const needles = [`name="${n}"`, `name='${n}'`];
  for (const needle of needles) {
    let pos = 0;
    while (pos < lower.length) {
      const idx = lower.indexOf(needle, pos);
      if (idx < 0) break;
      const tagStart = lower.lastIndexOf("<meta", idx);
      if (tagStart < 0) {
        pos = idx + 1;
        continue;
      }
      const tagEnd = lower.indexOf(">", idx);
      if (tagEnd < 0) break;
      const chunk = html.slice(tagStart, tagEnd + 1);
      const cm = /\bcontent\s*=\s*["']([^"']{0,2000})["']/i.exec(chunk);
      if (cm?.[1]) return cm[1]!.trim();
      pos = tagEnd + 1;
    }
  }
  return null;
}

function pageTitle(html: string): string | null {
  const lower = html.toLowerCase();
  const open = lower.indexOf("<title");
  if (open < 0) return null;
  const start = lower.indexOf(">", open);
  if (start < 0) return null;
  const end = lower.indexOf("</title", start);
  if (end < 0) return null;
  return html.slice(start + 1, end).trim();
}

export interface HtmlPageFallbacks {
  summaryFallback: string | null;
  ogImageUrl: string | null;
}

export function extractHtmlPageFallbacks(
  html: string,
  baseUrl: string,
): HtmlPageFallbacks {
  const body = capped(html);
  const ogDesc = metaContent(body, "og:description");
  const metaDesc = metaName(body, "description");
  const title = pageTitle(body);
  const summaryFallback =
    cleanSummary(ogDesc) ?? cleanSummary(metaDesc) ?? cleanSummary(title);
  const ogRaw = metaContent(body, "og:image");
  const ogImageUrl = ogRaw ? cleanUrl(ogRaw, baseUrl) : null;
  return { summaryFallback, ogImageUrl };
}

export interface HtmlFieldLabels {
  distance?: string;
  price?: string;
}

export interface HtmlFieldValues {
  distanceText: string | null;
  priceText: string | null;
}

/** Drop tags in linear time so "<th>Délka</th><td>30 km" reads "Délka 30 km". */
function textOnly(html: string): string {
  let out = "";
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      out += html.slice(i);
      break;
    }
    out += html.slice(i, lt);
    const gt = html.indexOf(">", lt);
    if (gt < 0 || gt - lt > 400) {
      out += " ";
      i = lt + 1;
    } else {
      out += " ";
      i = gt + 1;
    }
  }
  return out.replace(/&nbsp;/gi, " ").replace(/\r\n?/g, "\n");
}

const MAX_LABEL_HITS = 20;

/** Values following `label` (optional colon); callers pick the first that parses. */
function labelValues(text: string, label: string | undefined): string[] {
  if (!label) return [];
  const lower = text.toLowerCase();
  const needle = label.toLowerCase();
  const out: string[] = [];
  let pos = 0;
  while (out.length < MAX_LABEL_HITS) {
    const idx = lower.indexOf(needle, pos);
    if (idx < 0) break;
    pos = idx + needle.length;
    const rest = text.slice(pos, pos + 160).replace(/^[\s:：]+/, "");
    const line = rest.split("\n", 1)[0]!.replace(/\s+/g, " ").trim();
    if (line) out.push(line.slice(0, 120));
  }
  return out;
}

export function extractHtmlLabelledFields(
  html: string,
  labels: HtmlFieldLabels,
): HtmlFieldValues {
  const text = textOnly(capped(html));
  const distance = labelValues(text, labels.distance).find(
    (v) => parseHtmlDistanceField(v) !== null,
  );
  const price = labelValues(text, labels.price).find(
    (v) => parseHtmlPriceField(v) !== null,
  );
  return {
    distanceText: parseHtmlDistanceField(distance ?? null)?.label ?? null,
    priceText: price ?? null,
  };
}

export function parseHtmlDistanceField(
  value: string | null,
): { label: string; km: number } | null {
  if (!value) return null;
  return parseDistanceRangeKm(value);
}

export function parseHtmlPriceField(value: string | null): {
  amount: number | null;
  currency: "EUR" | "CZK" | null;
  note: string | null;
} | null {
  if (!value) return null;
  const v = value.trim();
  if (/^zdarma$/i.test(v) || /^free$/i.test(v)) {
    return { amount: 0, currency: null, note: "Zdarma" };
  }
  const m =
    /^(\d{1,3}(?:[ .]\d{3})+|\d{1,7})(?:,(\d{1,2})|,-)?\s*(Kč|Kc|CZK|EUR|€)?(?:\s|$)/i.exec(
      v,
    );
  if (m) {
    const amount = Number(
      `${m[1]!.replace(/[ .]/g, "")}${m[2] ? `.${m[2]}` : ""}`,
    );
    const cur = (m[3] ?? "").toUpperCase();
    const currency =
      cur === "KČ" || cur === "KC" || cur === "CZK"
        ? ("CZK" as const)
        : cur === "EUR" || cur === "€"
          ? ("EUR" as const)
          : null;
    if (Number.isFinite(amount) && amount >= 0 && amount <= 10_000_000) {
      return { amount, currency, note: m[0].trim().slice(0, 120) };
    }
  }
  if (/^\d/.test(v)) return null;
  return { amount: null, currency: null, note: v.slice(0, 120) };
}
