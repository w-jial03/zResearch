/**
 * ZR-WF-001 v1.4 Deterministic Grounding, True RCS Scoring, Canonical URL Dedup,
 * Hardened P0 Content-Aware Privacy Fingerprints, and Sentence/Claim Extraction.
 *
 * 100% Zero external dependencies (Node ESM stdlib only).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { QUOTE_MAX_SPLICE_SPAN, QUOTE_MIN_CHARS_CJK, QUOTE_MIN_CHARS_EN } from "../shared/constants.js";

// ═══════════════════════════════════════════════════════════════════════════
// 1. CANONICAL SOURCE URL NORMALIZATION & ANCHOR NORMALIZATION
// ═══════════════════════════════════════════════════════════════════════════

const TRACKING_PARAMS = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "fbclid", "gclid", "mc_cid", "mc_eid", "ref", "source", "spm", "from"
]);

export function canonicalizeSourceKey(source) {
  const raw = String(source || "").trim();
  if (!raw) return "";

  // arXiv canonical ID (merges /abs/, /html/, /pdf/ and v1/v2 versions)
  const mArxiv = raw.match(/arxiv\.org\/(?:abs|html|pdf)\/(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?/i)
    || raw.match(/^arxiv:(\d{4}\.\d{4,5})(?:v\d+)?$/i);
  if (mArxiv) return `arxiv:${mArxiv[1]}`;

  // DOI canonical ID
  const mDoi = raw.match(/(?:doi\.org\/|doi:\s*)(10\.\d{4,9}\/[^\s?#]+)/i);
  if (mDoi) return `doi:${mDoi[1].replace(/[.,;)]+$/, "").toLowerCase()}`;

  // GitHub canonical repo / specific issue / PR / release
  const mGh = raw.match(/github\.com\/([^/\s?#]+)\/([^/\s?#]+)(?:\/(issues|pull|discussions)\/(\d+)|\/releases\/tag\/([^/\s?#]+))?/i);
  if (mGh) {
    const owner = mGh[1].toLowerCase();
    const repo = mGh[2].replace(/\.git$/i, "").toLowerCase();
    if (mGh[3] && mGh[4]) return `github:${owner}/${repo}/${mGh[3].toLowerCase()}/${mGh[4]}`;
    if (mGh[5]) return `github:${owner}/${repo}/release/${mGh[5].toLowerCase()}`;
    return `github:${owner}/${repo}`;
  }

  // Generic HTTP(S) URL normalization
  if (/^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      const host = u.hostname.toLowerCase().replace(/^www\./, "");
      const pathname = u.pathname.replace(/\/+$/, "") || "";
      const kept = [];
      for (const [k, v] of u.searchParams.entries()) {
        if (!TRACKING_PARAMS.has(k.toLowerCase())) kept.push([k, v]);
      }
      kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
      const qs = kept.length > 0 ? "?" + kept.map(([k, v]) => `${k}=${v}`).join("&") : "";
      return `url:${host}${pathname}${qs}`;
    } catch {}
  }

  return `raw:${raw.toLowerCase().replace(/\s+/g, " ")}`;
}

export function normalizeAnchorKey(anchor) {
  return String(anchor || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_\-./·]+/g, "");
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. QUOTE GROUNDING & NUMERIC METRIC GROUNDING AGAINST SHA-256 SNAPSHOT
// ═══════════════════════════════════════════════════════════════════════════

export function normalizeForGrounding(text) {
  return String(text || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[`*_~#>|]/g, " ")
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, "\"")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u00A0\u2000-\u200B\u3000]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Compute sequence similarity ratio (equivalent to Python difflib.SequenceMatcher.ratio)
 * between two short/medium strings using longest matching block recursion.
 */
function sequenceMatchRatio(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = 600;
  const sa = a.length > maxLen ? a.slice(0, maxLen) : a;
  const sb = b.length > maxLen ? b.slice(0, maxLen) : b;

  // Dynamic programming longest common subsequence (character-level, space O(min))
  const n = sa.length;
  const m = sb.length;
  let prev = new Uint16Array(m + 1);
  let curr = new Uint16Array(m + 1);
  for (let i = 1; i <= n; i++) {
    const ca = sa.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      if (ca === sb.charCodeAt(j - 1)) {
        curr[j] = prev[j - 1] + 1;
      } else {
        curr[j] = prev[j] >= curr[j - 1] ? prev[j] : curr[j - 1];
      }
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
    curr.fill(0);
  }
  const lcs = prev[m];
  return (2 * lcs) / (n + m);
}

/**
 * Find the best fuzzy match ratio and character span of `seg` inside normalized `haystack`.
 * Prefers occurrences at or after `minPos` so multi-segment ellipsis quotes verify order & span.
 */
function bestSegmentMatchInText(seg, haystack, minPos = 0) {
  if (!seg || !haystack) return { score: 0, snippet: "", pos: -1, end: -1 };
  const exactAfter = haystack.indexOf(seg, Math.max(0, minPos));
  if (exactAfter !== -1) {
    return { score: 1.0, snippet: seg, pos: exactAfter, end: exactAfter + seg.length };
  }
  const exactAny = minPos > 0 ? haystack.indexOf(seg) : -1;
  if (exactAny !== -1) {
    return { score: 1.0, snippet: seg, pos: exactAny, end: exactAny + seg.length };
  }

  // Strip punctuation variant (handles minor comma/colon/hyphen diffs cleanly)
  const stripPunct = (s) => s.replace(/[^\p{L}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim();
  const segAlnum = stripPunct(seg);
  const hayAlnum = stripPunct(haystack);
  if (segAlnum.length >= 8) {
    const alIdx = hayAlnum.indexOf(segAlnum);
    if (alIdx !== -1) {
      // Approximate original offset using first 10-char anchor probe
      const anchor = seg.slice(0, Math.min(10, seg.length));
      const approx = haystack.indexOf(anchor, Math.max(0, minPos));
      const pos = approx !== -1 ? approx : Math.min(haystack.length, Math.round((alIdx / Math.max(1, hayAlnum.length)) * haystack.length));
      return { score: 0.97, snippet: segAlnum, pos, end: Math.min(haystack.length, pos + seg.length) };
    }
  }

  // Locate top candidate offsets using sampled 6-char (or 3-char for CJK) probes
  const probeLen = /[\u4e00-\u9fff]/.test(seg) ? Math.min(3, seg.length) : Math.min(6, seg.length);
  const candidateStarts = new Set();
  const step = Math.max(1, Math.floor(seg.length / 8));
  for (let p = 0; p + probeLen <= seg.length; p += step) {
    const probe = seg.slice(p, p + probeLen);
    let idx = haystack.indexOf(probe);
    let hits = 0;
    while (idx !== -1 && hits < 18) {
      const approxStart = Math.max(0, idx - p - 12);
      candidateStarts.add(Math.floor(approxStart / 16) * 16);
      idx = haystack.indexOf(probe, idx + probeLen);
      hits += 1;
    }
  }

  if (candidateStarts.size === 0 && haystack.length <= 4000) {
    for (let pos = 0; pos < haystack.length; pos += Math.max(20, Math.floor(seg.length / 2))) {
      candidateStarts.add(pos);
    }
  }

  let bestScore = 0;
  let bestSnippet = "";
  let bestPos = -1;
  let bestEnd = -1;
  const winLen = Math.min(haystack.length, Math.max(seg.length + 24, Math.ceil(seg.length * 1.18)));

  for (const start of candidateStarts) {
    const win = haystack.slice(start, start + winLen);
    const tightWin = haystack.slice(start, Math.min(haystack.length, start + seg.length + 12));
    const r1 = sequenceMatchRatio(seg, tightWin);
    const r2 = sequenceMatchRatio(seg, win.slice(0, seg.length));
    const r = Math.max(r1, r2);
    // Prefer later in-order match on near-tie
    const better = r > bestScore + 0.005 || (Math.abs(r - bestScore) <= 0.005 && start >= minPos && bestPos < minPos);
    if (better) {
      bestScore = r;
      bestSnippet = tightWin.slice(0, 120);
      bestPos = start;
      bestEnd = Math.min(haystack.length, start + seg.length);
      if (bestScore >= 0.98 && bestPos >= minPos) break;
    }
  }

  return { score: Number(bestScore.toFixed(4)), snippet: bestSnippet, pos: bestPos, end: bestEnd };
}

export function verifyQuoteAgainstSnapshot(quote, snapshotText, minScore = 0.90) {
  const normSnap = normalizeForGrounding(snapshotText);
  if (!normSnap) {
    return { ok: false, status: "NO_SNAPSHOT", score: 0, segments_checked: 0, unmatched_segments: [], match_pos: -1 };
  }

  const wholeNorm = normalizeForGrounding(quote);
  if (!wholeNorm) {
    return { ok: false, status: "UNVERIFIED", score: 0, segments_checked: 0, unmatched_segments: ["<empty quote>"], match_pos: -1 };
  }

  // Minimum informativeness check (prevents generic short filler phrases passing grounding)
  const hasCjk = /[\u4e00-\u9fff]/.test(wholeNorm);
  const cjkLen = wholeNorm.replace(/\s+/g, "").length;
  const wordCount = wholeNorm.split(/\s+/).filter((w) => w.length >= 2).length;
  if ((hasCjk && cjkLen < QUOTE_MIN_CHARS_CJK) || (!hasCjk && (wholeNorm.length < QUOTE_MIN_CHARS_EN || wordCount < 5))) {
    return {
      ok: false,
      status: "LOW_INFORMATIVENESS",
      score: 0,
      segments_checked: 0,
      unmatched_segments: [{
        segment: wholeNorm.slice(0, 120),
        reason: hasCjk
          ? `quote too short (${cjkLen} < ${QUOTE_MIN_CHARS_CJK} CJK chars)`
          : `quote too short/generic (${wholeNorm.length} chars, ${wordCount} words; need >= ${QUOTE_MIN_CHARS_EN} chars and >= 5 words)`
      }],
      match_pos: -1
    };
  }

  // Split multi-part quotes on ellipsis ("...", "…", "[...]")
  const rawSegs = String(quote || "")
    .split(/\s*(?:\[\s*\.{3}\s*\]|\.{3,}|…+)\s*/)
    .map((s) => normalizeForGrounding(s))
    .filter((s) => s.length >= 8);

  const segments = rawSegs.length > 0 ? rawSegs : [wholeNorm];

  let minSegScore = 1.0;
  const unmatched = [];
  let prevPos = -1;
  let prevEnd = -1;
  let firstPos = -1;

  for (const seg of segments) {
    const res = bestSegmentMatchInText(seg, normSnap, prevPos >= 0 ? prevPos : 0);
    if (res.score < minSegScore) minSegScore = res.score;
    if (res.score < minScore) {
      unmatched.push({
        segment: seg.slice(0, 120),
        best_score: res.score,
        closest_excerpt: res.snippet
      });
      continue;
    }
    if (firstPos === -1) firstPos = res.pos;
    if (prevPos >= 0 && res.pos >= 0) {
      if (res.pos < prevPos) {
        unmatched.push({
          segment: seg.slice(0, 120),
          best_score: res.score,
          reason: "ellipsis segment appears BEFORE previous segment in snapshot (order inverted)"
        });
        continue;
      }
      if (res.pos - prevEnd > QUOTE_MAX_SPLICE_SPAN) {
        unmatched.push({
          segment: seg.slice(0, 120),
          best_score: res.score,
          reason: `ellipsis splice gap too large (${res.pos - prevEnd} > ${QUOTE_MAX_SPLICE_SPAN} chars)`
        });
        continue;
      }
    }
    prevPos = res.pos;
    prevEnd = res.end;
  }

  const spliceErr = unmatched.some((u) => u && u.reason && u.reason.includes("ellipsis"));
  return {
    ok: unmatched.length === 0,
    status: unmatched.length === 0 ? "VERIFIED" : (spliceErr ? "SPLICING_OUT_OF_RANGE" : "UNVERIFIED"),
    score: Number(minSegScore.toFixed(4)),
    segments_checked: segments.length,
    unmatched_segments: unmatched,
    match_pos: firstPos
  };
}

const METRIC_CLAUSE_STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "our", "their", "your", "are", "was", "were",
  "has", "have", "had", "not", "but", "all", "can", "per", "via", "about", "around", "over", "under",
  "than", "more", "less", "only", "also", "very", "high", "low", "new", "best", "rate", "value",
  "improves", "improved", "achieves", "achieved", "reaches", "reached", "shows", "gives", "up", "to",
  "of", "in", "on", "at", "by", "as", "is", "be", "an", "or", "vs", "etc", "max", "min", "avg"
]);

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractClauseKeywords(clause) {
  const kws = new Set();
  const low = String(clause || "").normalize("NFKC").toLowerCase();
  for (const m of (low.match(/[a-z][a-z0-9_-]{1,24}/g) || [])) {
    if (!METRIC_CLAUSE_STOPWORDS.has(m)) kws.add(m);
  }
  for (const m of (low.match(/[\u4e00-\u9fff]{2,8}/g) || [])) {
    // Add 2-char stems for Chinese metric terms (e.g. 成功率/吞吐/时延/精度/显存/能耗/带宽)
    if (m.length <= 4) kws.add(m);
    else {
      for (let i = 0; i <= m.length - 2; i += 2) kws.add(m.slice(i, i + 2));
    }
  }
  return Array.from(kws);
}

/**
 * Extract concrete benchmark/spec numbers from `key_metrics` and verify them inside
 * the captured snapshot using strict numeric boundaries + local context co-occurrence.
 * Threshold: 100% required when <= 3 numbers, >= 80% when > 3 numbers.
 */
export function verifyMetricsAgainstSnapshot(keyMetrics, snapshotText, quoteAnchorPos = -1) {
  const raw = String(keyMetrics || "").trim();
  if (!raw || /(?:n\/a|定性原文|定性结论|定性分析|qualitative)/i.test(raw)) {
    return { ok: true, status: "QUALITATIVE", checked: 0, matched: 0, missing: [] };
  }

  const normSnap = String(snapshotText || "").normalize("NFKC").toLowerCase();
  const snapCompact = normSnap.replace(/,/g, "");

  const clauses = raw.split(/[;；\n|]+/).map((c) => c.trim()).filter(Boolean);
  const tokens = [];
  const seen = new Set();
  const numRe = /(?<![a-z0-9_.])(\d{1,3}(?:,\d{3})+|\d+\.\d+|\d+)(%?)(?![a-z0-9_])/gi;

  for (const clause of (clauses.length > 0 ? clauses : [raw])) {
    const clauseKws = extractClauseKeywords(clause);
    let m;
    numRe.lastIndex = 0;
    while ((m = numRe.exec(clause)) !== null) {
      const numRaw = m[1];
      const pct = m[2] === "%";
      const numClean = numRaw.replace(/,/g, "");
      const val = Number(numClean);
      if (!Number.isFinite(val)) continue;
      if (!pct && !numClean.includes(".") && val >= 0 && val <= 9) continue;
      if (!pct && !numClean.includes(".") && val >= 1990 && val <= 2035) continue;
      const key = pct ? `${numClean}%` : numClean;
      if (!seen.has(key)) {
        seen.add(key);
        // Also extract immediate ±36-char phrase keywords around this number
        const localPhrase = clause.slice(Math.max(0, m.index - 36), Math.min(clause.length, m.index + m[0].length + 36));
        const localKws = extractClauseKeywords(localPhrase);
        tokens.push({ key, numClean, val, pct, kws: localKws.length > 0 ? localKws : clauseKws });
      }
    }
  }

  if (tokens.length === 0) {
    return { ok: true, status: "QUALITATIVE", checked: 0, matched: 0, missing: [] };
  }

  const missing = [];
  let matched = 0;
  for (const tok of tokens) {
    const candidates = [{ str: tok.numClean, isDecAlt: false }];
    if (tok.numClean.includes(".")) {
      const trimmed = String(Number(tok.numClean));
      if (trimmed !== tok.numClean) candidates.push({ str: trimmed, isDecAlt: false });
    }
    if (tok.pct) {
      const dec = (tok.val / 100).toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
      if (dec) candidates.push({ str: dec, isDecAlt: true });
      const dec2 = (tok.val / 100).toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
      if (dec2 && dec2 !== dec) candidates.push({ str: dec2, isDecAlt: true });
    } else if (tok.numClean.startsWith("0.") && tok.val > 0 && tok.val < 1) {
      const asPct = (tok.val * 100).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
      if (asPct) candidates.push({ str: asPct, isDecAlt: false });
      const asPct1 = (tok.val * 100).toFixed(1).replace(/0+$/, "").replace(/\.$/, "");
      if (asPct1 && asPct1 !== asPct) candidates.push({ str: asPct1, isDecAlt: false });
    }

    let tokMatched = false;
    for (const cand of candidates) {
      if (!cand.str) continue;
      // Strict numeric boundary: "8.3" must NOT match inside "58.3", "64" must NOT match inside "640"
      const bRe = new RegExp(`(?<![\\d.])${escapeRegExp(cand.str)}(?![\\d])`, "g");
      let bm;
      while ((bm = bRe.exec(snapCompact)) !== null) {
        const idx = bm.index;
        const end = idx + cand.str.length;
        // If metric explicitly states a percentage (e.g. "64%"), require "%" / "percent" nearby unless matching decimal form (0.64)
        if (tok.pct && !cand.isDecAlt) {
          const pctWin = snapCompact.slice(Math.max(0, idx - 12), Math.min(snapCompact.length, end + 18));
          if (!/(%|percent|百分比|百分点)/i.test(pctWin)) continue;
        }
        // Local context co-occurrence check (±180 chars) OR fallback to ±500 chars of verified quote when no keywords exist
        if (tok.kws.length > 0) {
          const ctxWin = snapCompact.slice(Math.max(0, idx - 180), Math.min(snapCompact.length, end + 180));
          const hasKw = tok.kws.some((kw) => {
            if (/^[a-z0-9_-]{1,3}$/.test(kw)) {
              return new RegExp(`(?<![a-z0-9])${escapeRegExp(kw)}(?![a-z0-9])`, "i").test(ctxWin);
            }
            return ctxWin.includes(kw);
          });
          if (!hasKw) continue;
        } else if (quoteAnchorPos >= 0 && Math.abs(idx - quoteAnchorPos) > 500) {
          continue;
        }
        tokMatched = true;
        break;
      }
      if (tokMatched) break;
    }

    if (tokMatched) matched += 1;
    else missing.push(tok.key);
  }

  const ratio = matched / tokens.length;
  const threshold = tokens.length <= 3 ? 1.0 : 0.80;
  const ok = ratio >= threshold;
  return {
    ok,
    status: ok ? "VERIFIED" : "UNGROUNDED_METRICS",
    checked: tokens.length,
    matched,
    ratio: Number(ratio.toFixed(4)),
    threshold,
    missing
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. ENGINE-COMPUTED TRUE RCS = 0.45*REL + 0.35*AUTH + 0.20*REC
// ═══════════════════════════════════════════════════════════════════════════

const HIGH_AUTH_HOSTS = new Map([
  ["arxiv.org", 8.6],
  ["nature.com", 9.6],
  ["science.org", 9.6],
  ["ieee.org", 9.2],
  ["ieeexplore.ieee.org", 9.2],
  ["dl.acm.org", 9.2],
  ["acm.org", 9.0],
  ["openreview.net", 8.8],
  ["proceedings.mlr.press", 9.0],
  ["aclanthology.org", 9.0],
  ["pubmed.ncbi.nlm.nih.gov", 9.2],
  ["semanticscholar.org", 8.4],
  ["doi.org", 8.8],
  ["github.com", 8.2],
  ["huggingface.co", 8.4],
  ["ietf.org", 9.4],
  ["datatracker.ietf.org", 9.4],
  ["rfc-editor.org", 9.5],
  ["w3.org", 9.3],
  ["iso.org", 9.5],
  ["3gpp.org", 9.4],
  ["itu.int", 9.4],
  ["nist.gov", 9.4],
  ["patents.google.com", 8.8],
  ["uspto.gov", 9.3],
  ["epo.org", 9.3],
  ["wipo.int", 9.3],
  ["mlcommons.org", 9.0],
  ["paperswithcode.com", 8.5],
  ["pytorch.org", 8.8],
  ["nvidia.com", 8.6],
  ["developer.nvidia.com", 8.6],
  ["docs.nvidia.com", 8.8],
  ["openai.com", 8.6],
  ["anthropic.com", 8.6],
  ["deepmind.google", 8.8],
  ["ai.meta.com", 8.6],
  ["research.google", 8.8],
  ["microsoft.com", 8.5],
  ["aws.amazon.com", 8.4],
  ["cloud.google.com", 8.4]
]);

const LOW_TRUST_HOSTS = new Set([
  "csdn.net", "blog.csdn.net", "jianshu.com", "blogspot.com", "wordpress.com",
  "medium.com", "towardsdatascience.com", "cnblogs.com", "sohu.com", "163.com", "baijiahao.baidu.com"
]);

const TOP_VENUE_SIGNAL_RE = /\b(CVPR|ICCV|ECCV|NeurIPS|NIPS|ICML|ICLR|ACL|EMNLP|NAACL|CoRL|RSS|ICRA|IROS|SIGCOMM|NSDI|OSDI|SOSP|ASPLOS|ISCA|MICRO|PLDI|POPL|CCS|S&P|USENIX|KDD|WWW|SIGIR|SIGGRAPH|Nature|Science|Cell|Lancet|IEEE|ACM|3GPP|IETF|RFC|ISO|IEC|NIST|USPTO|EPO|WIPO|Official|Apache-2\.0|MIT|BSD)\b/i;

let _seedHostIndex = null;
function getSeedHostIndex(seedDir) {
  if (_seedHostIndex !== null) return _seedHostIndex;
  const map = new Map();
  const buckets = (seedDir && (seedDir.tracks || seedDir.stages)) || {};
  for (const track of Object.values(buckets)) {
    for (const src of (track?.sources || [])) {
      const u = String(src?.url || src?.domain || "").trim();
      if (!u) continue;
      let host = "";
      try {
        host = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.toLowerCase().replace(/^www\./, "");
      } catch {}
      if (!host) continue;
      const tier = String(src?.tier || "T2").toUpperCase();
      const score = tier === "T1" ? 9.0 : 7.8;
      if (!map.has(host) || score > map.get(host)) map.set(host, score);
    }
  }
  _seedHostIndex = map;
  return map;
}

export function computeEngineRCS({ stage = "S2", source = "", authority = "", date = "", timeWindow = "2024-2026", relScore, relReason = "", seedDir = null }) {
  const st = String(stage || "S2").toUpperCase();
  const rel = Math.max(1.0, Math.min(10.0, Number.isFinite(Number(relScore)) ? Number(relScore) : 7.5));

  // 1) Deterministic AUTH (1.0 .. 10.0)
  let host = "";
  const srcStr = String(source || "").trim();
  if (/^https?:\/\//i.test(srcStr)) {
    try {
      host = new URL(srcStr).hostname.toLowerCase().replace(/^www\./, "");
    } catch {}
  }

  let auth = 5.6;
  let domainMatchedAuth = false;
  let isLowTrust = false;
  const seedMap = getSeedHostIndex(seedDir);
  if (host) {
    const parts = host.split(".");
    const rootDomain = parts.length >= 2 ? parts.slice(-2).join(".") : host;
    if (HIGH_AUTH_HOSTS.has(host)) {
      auth = HIGH_AUTH_HOSTS.get(host);
      domainMatchedAuth = true;
    } else if (seedMap.has(host)) {
      auth = seedMap.get(host);
      domainMatchedAuth = true;
    } else if (HIGH_AUTH_HOSTS.has(rootDomain)) {
      auth = HIGH_AUTH_HOSTS.get(rootDomain) - 0.2;
      domainMatchedAuth = true;
    } else if (seedMap.has(rootDomain)) {
      auth = seedMap.get(rootDomain) - 0.2;
      domainMatchedAuth = true;
    } else if (LOW_TRUST_HOSTS.has(host) || LOW_TRUST_HOSTS.has(rootDomain)) {
      auth = st === "S9" ? 6.2 : 4.5;
      isLowTrust = true;
    } else if (/\.(gov|edu|mil|int)$/i.test(host) || /\.gov\.[a-z]{2}$/i.test(host) || /\.edu\.[a-z]{2}$/i.test(host) || /\.ac\.[a-z]{2}$/i.test(host)) {
      auth = 8.8;
      domainMatchedAuth = true;
    } else if (host.endsWith(".org")) {
      auth = 7.4;
      domainMatchedAuth = true;
    } else {
      auth = 6.2;
    }
  } else if (/^(doi:|arxiv:|rfc\s*\d+|iso|iec|3gpp|gb\/t|us\d{7,}|cn\d{7,}|ep\d{7,}|wo\d{4})/i.test(srcStr)) {
    auth = 8.6;
    domainMatchedAuth = true;
  }

  // Authority string bonus applies ONLY when domain wasn't already scored via authoritative registry AND is not low-trust
  const authStr = String(authority || "").trim();
  if (!domainMatchedAuth && !isLowTrust) {
    if (TOP_VENUE_SIGNAL_RE.test(authStr)) {
      auth = Math.min(7.4, auth + 0.6);
    } else if (authStr.length >= 4 && auth < 6.8) {
      auth = Math.min(7.0, auth + 0.4);
    }
  }
  auth = Number(Math.max(1.0, Math.min(10.0, auth)).toFixed(2));

  // 2) Deterministic REC (1.0 .. 10.0)
  const nowYear = new Date().getUTCFullYear();
  let startYear = nowYear - 2;
  let endYear = nowYear;
  const twMatches = String(timeWindow || "").match(/(?<!\d)(19\d{2}|20\d{2})(?!\d)/g);
  if (twMatches && twMatches.length >= 2) {
    startYear = Number(twMatches[0]);
    endYear = Number(twMatches[1]);
  } else if (twMatches && twMatches.length === 1) {
    startYear = Number(twMatches[0]);
    endYear = Math.max(nowYear, startYear);
  }

  let rec = 5.0; // Missing/undated penalty
  const dm = String(date || "").match(/(?<!\d)(19\d{2}|20\d{2})(?!\d)/);
  if (dm) {
    const y = Number(dm[1]);
    if (y >= endYear) {
      rec = 10.0;
    } else if (y >= startYear) {
      const span = Math.max(1, endYear - startYear);
      rec = 8.5 + 1.5 * ((y - startYear) / span);
    } else {
      const age = startYear - y;
      // Standards (S4) and Patents (S5) decay more gently
      const decayPerYear = (st === "S4" || st === "S5") ? 0.6 : 1.2;
      rec = Math.max(3.5, 8.2 - age * decayPerYear);
    }
  }
  rec = Number(Math.max(1.0, Math.min(10.0, rec)).toFixed(2));

  // 3) Final weighted RCS = 0.45*REL + 0.35*AUTH + 0.20*REC
  const score = Number((0.45 * rel + 0.35 * auth + 0.20 * rec).toFixed(2));
  return {
    score,
    breakdown: {
      rel: Number(rel.toFixed(2)),
      auth,
      rec,
      weights: { rel: 0.45, auth: 0.35, rec: 0.20 },
      rel_reason: String(relReason || "").trim()
    }
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. HARDENED P0 CONTENT-AWARE PRIVACY FINGERPRINTS & SECRET DETECTION
// ═══════════════════════════════════════════════════════════════════════════

const CODE_SCAN_EXTS = new Set([
  ".py", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".go", ".rs", ".java",
  ".c", ".cc", ".cpp", ".h", ".hpp", ".cs", ".rb", ".php", ".sh",
  ".yaml", ".yml", ".json", ".toml", ".ini", ".cfg", ".conf", ".env", ".md"
]);

const COMMON_STOP_IDENTIFIERS = new Set([
  "function", "return", "import", "export", "default", "module", "exports", "require",
  "config", "configuration", "settings", "options", "params", "parameters", "arguments",
  "string", "number", "boolean", "object", "array", "buffer", "stream", "promise",
  "async", "await", "static", "public", "private", "protected", "interface", "abstract",
  "class", "struct", "typedef", "namespace", "package", "library", "framework", "runtime",
  "request", "response", "headers", "status", "statuscode", "payload", "message", "error",
  "warning", "exception", "timeout", "retries", "callback", "handler", "listener", "context",
  "session", "workspace", "directory", "filename", "filepath", "encoding", "content",
  "document", "element", "component", "container", "wrapper", "template", "renderer",
  "database", "connection", "transaction", "metadata", "timestamp", "datetime", "duration",
  "version", "license", "readme", "changelog", "makefile", "dockerfile", "gitignore",
  "undefined", "nullable", "optional", "required", "readonly", "writable", "iterable",
  "utf8", "ascii", "base64", "sha256", "localhost", "example", "placeholder", "benchmark",
  "training", "inference", "dataset", "pipeline", "scheduler", "optimizer", "checkpoint",
  "embedding", "attention", "transformer", "tokenizer", "gradient", "lossfunction",
  "zresearch", "evidence", "snapshot", "manifest", "preflight", "synthesis", "verifier"
]);

const SECRET_PATTERNS = [
  { name: "AWS_ACCESS_KEY", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "OPENAI_OR_API_SK", re: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/ },
  { name: "GITHUB_TOKEN", re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { name: "GITLAB_TOKEN", re: /\bglpat-[A-Za-z0-9_-]{20,}\b/ },
  { name: "PRIVATE_KEY_HEADER", re: /BEGIN\s+(?:RSA|EC|OPENSSH|PGP)?\s*PRIVATE\s+KEY/i },
  { name: "INTERNAL_DOMAIN", re: /\b[a-z0-9-]{2,}\.(?:intra|internal|corp|lan|localdomain)\b/i },
  { name: "PRIVATE_IPV4", re: /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})\b/ }
];

const PUBLIC_ENV_AND_TECH_ALLOWLIST = new Set([
  // Common public environment variables (must NOT trigger false-positive P0 blocks)
  "cuda_visible_devices", "cuda_launch_blocking", "ld_library_path", "dyld_library_path",
  "pythonpath", "pythonhome", "pythonunbuffered", "node_env", "node_options",
  "http_proxy", "https_proxy", "no_proxy", "all_proxy", "ssl_cert_file",
  "hf_token", "hf_home", "hf_endpoint", "transformers_cache", "torch_home",
  "openai_api_key", "anthropic_api_key", "gemini_api_key", "aws_access_key_id",
  "aws_secret_access_key", "aws_default_region", "omp_num_threads", "mkl_num_threads",
  "nccl_debug", "nccl_ib_disable", "nccl_p2p_disable", "tokenizers_parallelism",
  "max_workers", "default_timeout", "log_level", "debug_mode",
  // Common public CamelCase frameworks, standards & stdlib error/class names
  "pytorch", "tensorflow", "numpy", "scipy", "fastapi", "javascript", "typescript",
  "github", "gitlab", "huggingface", "openai", "anthropic", "deepseek", "langchain",
  "langgraph", "llamaindex", "isaaclab", "isaacsim", "mujoco", "pybullet", "open3d",
  "trimesh", "opencv", "matplotlib", "dataframe", "ndarray", "pathlib", "datetime",
  "typeerror", "valueerror", "runtimeerror", "keyerror", "indexerror", "oserror",
  "attributeerror", "importerror", "filenotfounderror", "notimplementederror",
  "jsondecodeerror", "assertionerror", "syntaxerror", "referenceerror",
  "arraybuffer", "sharedarraybuffer", "uint8array", "int32array", "float32array",
  "urlsearchparams", "abortcontroller", "eventemitter", "readstream", "writestream",
  "markdown", "readme", "changelog", "dockerfile", "makefile", "pyproject", "zresearch"
]);

export function extractLocalPrivacyFingerprints(absWs, files) {
  const counts = new Map();
  const bump = (tok, weight = 1) => {
    const clean = String(tok || "").trim();
    const low = clean.toLowerCase();
    if (clean.length < 5 || clean.length > 48) return;
    if (COMMON_STOP_IDENTIFIERS.has(low) || PUBLIC_ENV_AND_TECH_ALLOWLIST.has(low)) return;
    const prev = counts.get(low);
    if (prev) {
      prev.count += weight;
    } else {
      counts.set(low, { canonical: clean, count: weight });
    }
  };

  // 1) Filename stems (>= 6 chars, non-generic)
  for (const f of (files || []).slice(0, 80)) {
    const base = path.basename(f.rel_path, path.extname(f.rel_path));
    if (base.length >= 6) bump(base, 3);
  }

  // 2) Content-level proprietary identifier scan (up to 40 text/code files, 32KB each)
  let scanned = 0;
  for (const f of (files || [])) {
    if (scanned >= 40) break;
    const ext = path.extname(f.rel_path).toLowerCase();
    if (!CODE_SCAN_EXTS.has(ext) || (f.size || 0) > 256 * 1024) continue;
    const full = path.join(absWs, f.rel_path);
    let text = "";
    try {
      const fd = fs.openSync(full, "r");
      const buf = Buffer.alloc(Math.min(32768, Math.max(1, f.size || 32768)));
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      fs.closeSync(fd);
      text = buf.slice(0, n).toString("utf8");
    } catch {
      continue;
    }
    scanned += 1;

    const baseLower = path.basename(f.rel_path).toLowerCase();
    // README titles & package manifests carry high-signal project codenames
    if (baseLower.startsWith("readme")) {
      for (const hm of (text.match(/^#{1,2}\s+([^\r\n]+)/gm) || []).slice(0, 4)) {
        for (const w of (hm.match(/\b(?:[A-Z][a-z]+[A-Z][A-Za-z0-9]+|[A-Z][a-z]{2,}\d+[A-Za-z0-9]*)\b/g) || [])) {
          bump(w, 3);
        }
      }
    } else if (baseLower === "package.json") {
      const nm = text.match(/"name"\s*:\s*"(@?[a-zA-Z0-9._/-]{5,48})"/);
      if (nm) bump(nm[1].replace(/^@[^/]+\//, ""), 3);
    } else if (baseLower === "pyproject.toml") {
      const nm = text.match(/^\s*name\s*=\s*["']([a-zA-Z0-9._-]{5,48})["']/m);
      if (nm) bump(nm[1], 3);
    }

    // Proprietary SNAKE_CASE / SCREAMING_SNAKE identifiers (filtered against public env allowlist)
    for (const m of (text.match(/\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+){1,}\b/g) || [])) {
      if (m.length >= 9 && m.length <= 48) {
        const parts = m.split("_").filter(Boolean);
        if (parts.length >= 3 || /\d/.test(m) || /^[A-Z][A-Z0-9_]{8,}$/.test(m)) {
          bump(m, 1);
        }
      }
    }

    // CamelCase / PascalCase proprietary names (e.g. NebulaRig, NebulaRigExporter)
    for (const m of (text.match(/\b[A-Z][a-z]+[A-Z][A-Za-z0-9]{1,}\b/g) || [])) {
      if (m.length >= 6 && m.length <= 48) bump(m, 1);
    }

    // Alphanumeric internal codenames (e.g. Orion7, Titan3X)
    for (const m of (text.match(/\b[A-Z][a-z]{2,}\d+[A-Za-z0-9]*\b/g) || [])) {
      if (m.length >= 5 && m.length <= 32) bump(m, 1);
    }

    // Internal domains (e.g. git.corp.intra, api.myorg.internal)
    for (const m of (text.match(/\b[a-z0-9.-]{4,}\.(?:intra|internal|corp|localdomain)\b/gi) || [])) {
      bump(m.toLowerCase(), 5);
    }
  }

  // Keep tokens appearing >= 2 times (or filenames/titles/domains with weight >= 3), ranked by frequency desc
  return Array.from(counts.values())
    .filter((v) => v.count >= 2 || (v.canonical.includes("_") && v.canonical.length >= 12))
    .sort((a, b) => (b.count - a.count) || (b.canonical.length - a.canonical.length))
    .slice(0, 80)
    .map((v) => v.canonical);
}

export function checkPrivacyLeak(text, privateTokens = []) {
  const raw = String(text || "");
  const low = raw.toLowerCase();
  const hits = [];

  for (const tok of (privateTokens || [])) {
    const t = String(tok || "").trim().toLowerCase();
    if (t.length < 5) continue;
    const matched = t.length <= 7
      ? new RegExp(`(?<![a-z0-9_])${escapeRegExp(t)}(?![a-z0-9_])`, "i").test(low)
      : low.includes(t);
    if (matched) hits.push(tok);
  }
  for (const pat of SECRET_PATTERNS) {
    if (pat.re.test(raw)) {
      hits.push(`[SECRET:${pat.name}]`);
    }
  }
  return Array.from(new Set(hits));
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. SHARED CITATION & HEADING PATTERNS + SENTENCE-LEVEL C_COV / CLAIM AUDIT
// ═══════════════════════════════════════════════════════════════════════════

// Strict Part II matcher (safe in M1: requires explicit "Part II/2" or project-scoped Chinese/English label)
export const PART2_HEADING_BODY_RE = /Part\s*(?:II|2)\b|项目演进|项目调整建议|项目改造建议|本地项目对标|本地项目诊断|Project\s+Advisory/i;
export const PART2_HEADING_LINE_RE = /^#{1,2}\s+.*(?:Part\s*(?:II|2)\b|项目演进|项目调整建议|项目改造建议|本地项目对标|本地项目诊断|Project\s+Advisory)/mi;

const MULTI_BRACKET_CITE_RE = /\[((?:S\d+-\d+|S\*-\d+|XD-\d+)(?:\s*[,;、]\s*(?:S\d+-\d+|S\*-\d+|XD-\d+))*)\]/g;

/**
 * Extract all evidence / cross-domain citation IDs from text.
 * Handles both single `[S2-001]` and multi-ID `[S2-001, S2-002; XD-001]` brackets.
 */
export function extractBracketCitations(text) {
  const ids = [];
  const raw = String(text || "");
  for (const m of raw.matchAll(MULTI_BRACKET_CITE_RE)) {
    const parts = m[1].split(/\s*[,;、]\s*/).filter(Boolean);
    for (const p of parts) ids.push(p);
  }
  return ids;
}

export function splitSubstantiveSentences(mdText) {
  const units = [];
  let inCode = false;

  for (const raw of String(mdText || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("```")) { inCode = !inCode; continue; }
    if (inCode || !line) continue;
    if (line.startsWith("#") || line.startsWith("---") || line.startsWith("<!--") || line.startsWith(">")) continue;
    // Skip table separator rows and table header rows
    if (/^\|?[\s:-]+\|[\s|:-]+$/.test(line)) continue;
    if (line.startsWith("|") && line.endsWith("|")) {
      if (/(?:\|\s*(?:ID|编号|阶段|维度|技术路线|代表方案|典型应用场景|追查编号)\s*\|)/i.test(line)) continue;
      if (line.length >= 28) units.push(line);
      continue;
    }

    // Split prose paragraph / bullet into sentences (respecting decimals like 0.6884 and abbreviations)
    const cleaned = line.replace(/^[-*+]\s+/, "").replace(/^\d+\.\s+/, "");
    // Protect decimal numbers and [S2-001] before sentence splitting
    const sentenceParts = cleaned
      .split(/(?<=[。！？!?])\s*|(?<=[a-zA-Z0-9\]\)])\. (?=[A-Z\u4e00-\u9fff\[`*])/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 24);

    if (sentenceParts.length > 0) {
      units.push(...sentenceParts);
    } else if (cleaned.length >= 28) {
      units.push(cleaned);
    }
  }
  return units;
}

export function computeSentenceCitationCoverage(mdText, validExtIds, validXdIds = new Set()) {
  const sentences = splitSubstantiveSentences(mdText);
  let cited = 0;
  for (const s of sentences) {
    const ids = extractBracketCitations(s);
    const hasValid = ids.some((id) => validExtIds.has(id) || validXdIds.has(id));
    if (hasValid) cited += 1;
  }
  return {
    ratio: sentences.length === 0 ? 0 : cited / sentences.length,
    cited,
    substantive: sentences.length,
    granularity: "sentence"
  };
}

function tokenizeForBm25(text) {
  const low = String(text || "").normalize("NFKC").toLowerCase();
  const toks = [];
  for (const w of (low.match(/[a-z0-9]+(?:\.[a-z0-9]+)?/g) || [])) {
    if (w.length >= 2) toks.push(w);
  }
  for (const run of (low.match(/[\u4e00-\u9fff]{2,}/g) || [])) {
    for (let i = 0; i < run.length - 1; i++) toks.push(run.slice(i, i + 2));
  }
  return toks;
}

/**
 * Compact zero-dependency BM25 retriever (k1=1.5, b=0.75) that extracts the top-K
 * raw snapshot passages most relevant to a claim, eliminating circular LLM-summary verification.
 */
export function extractTopSnapshotPassages(snapshotText, queryText, topK = 3, chunkChars = 360) {
  const raw = String(snapshotText || "").trim();
  if (!raw) return [];

  // Split into clean ~chunkChars passages along paragraph/sentence boundaries
  const paras = raw.split(/\r?\n\s*\r?\n+/).map((p) => p.replace(/\s+/g, " ").trim()).filter((p) => p.length >= 24);
  const chunks = [];
  for (const p of (paras.length > 0 ? paras : [raw.replace(/\s+/g, " ").trim()])) {
    if (p.length <= chunkChars + 80) {
      chunks.push(p);
    } else {
      const step = Math.max(120, Math.floor(chunkChars * 0.75));
      for (let i = 0; i < p.length && chunks.length < 180; i += step) {
        const sl = p.slice(i, i + chunkChars).trim();
        if (sl.length >= 24) chunks.push(sl);
      }
    }
  }
  if (chunks.length <= topK) return chunks;

  const qTerms = Array.from(new Set(tokenizeForBm25(queryText)));
  if (qTerms.length === 0) return chunks.slice(0, topK);

  const docs = chunks.map((c) => {
    const t = tokenizeForBm25(c);
    const tf = new Map();
    for (const w of t) tf.set(w, (tf.get(w) || 0) + 1);
    return { text: c, len: Math.max(1, t.length), tf };
  });
  const N = docs.length;
  const avgLen = docs.reduce((acc, d) => acc + d.len, 0) / N;
  const df = new Map();
  for (const qt of qTerms) {
    let c = 0;
    for (const d of docs) if (d.tf.has(qt)) c++;
    df.set(qt, c);
  }

  const k1 = 1.5;
  const b = 0.75;
  const scored = docs.map((d, idx) => {
    let score = 0;
    for (const qt of qTerms) {
      const f = d.tf.get(qt) || 0;
      if (f === 0) continue;
      const idf = Math.log(1 + (N - (df.get(qt) || 0) + 0.5) / ((df.get(qt) || 0) + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (d.len / avgLen))));
    }
    return { idx, score, text: d.text };
  });

  scored.sort((a, b2) => (b2.score - a.score) || (a.idx - b2.idx));
  return scored.slice(0, topK).map((x) => x.text);
}

function deterministicShuffle(arr, seedHex) {
  const out = arr.slice();
  let s = (parseInt(String(seedHex || "deadbeef").slice(0, 8), 16) >>> 0) || 0x9e3779b9;
  const nextRand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

export function extractCitedClaimsForAudit(part1Text, evidence = [], xdomCards = [], maxClaims = 25, snapshotLoader = null) {
  const evById = new Map(evidence.map((e) => [e.id, e]));
  const xdById = new Map(xdomCards.map((x) => [x.id, x]));
  const sentences = splitSubstantiveSentences(part1Text);
  const reportSha = crypto.createHash("sha256").update(String(part1Text || ""), "utf8").digest("hex");

  const rawClaims = [];
  for (const s of sentences) {
    const ids = Array.from(new Set(extractBracketCitations(s)));
    const validIds = ids.filter((id) => evById.has(id) || xdById.has(id));
    if (validIds.length === 0) continue;
    rawClaims.push({
      claim_text: s,
      cited_ids: validIds,
      has_numbers: /\d+(?:\.\d+)?%?/.test(s)
    });
  }

  // Deterministic hash-seeded sampling: unpredictable before drafting, reproducible per report SHA-256
  let selected = rawClaims;
  if (rawClaims.length > maxClaims) {
    const numShuffled = deterministicShuffle(rawClaims.filter((c) => c.has_numbers), reportSha);
    const proseShuffled = deterministicShuffle(rawClaims.filter((c) => !c.has_numbers), reportSha.slice(8) + reportSha.slice(0, 8));
    const numQuota = Math.min(numShuffled.length, Math.ceil(maxClaims * 0.7));
    selected = [...numShuffled.slice(0, numQuota), ...proseShuffled].slice(0, maxClaims);
  }

  const snapCache = new Map();
  const loadSnapText = (sha) => {
    if (!sha || typeof snapshotLoader !== "function") return "";
    if (!snapCache.has(sha)) {
      try {
        const obj = snapshotLoader(sha);
        snapCache.set(sha, obj && obj.integrity_ok ? String(obj.content || "") : "");
      } catch {
        snapCache.set(sha, "");
      }
    }
    return snapCache.get(sha);
  };

  return selected.map((c, idx) => {
    const citedCards = c.cited_ids.map((id) => {
      const e = evById.get(id);
      if (e) {
        const snapTxt = loadSnapText(e.snapshot_sha256);
        const passages = snapTxt ? extractTopSnapshotPassages(snapTxt, c.claim_text, 3) : [];
        return {
          id: e.id,
          title: e.title,
          quote: e.quote,
          snapshot_provenance: e.snapshot_provenance || "none",
          quote_grounded: e.quote_grounding?.status || "NO_SNAPSHOT",
          evidence_passages: passages
        };
      }
      const xd = xdById.get(id);
      const snapTxt = loadSnapText(xd.snapshot_sha256);
      const passages = snapTxt ? extractTopSnapshotPassages(snapTxt, c.claim_text, 3) : [];
      return {
        id: xd.id,
        title: xd.mechanism_title,
        quote: xd.quote,
        snapshot_provenance: xd.snapshot_provenance || "none",
        quote_grounded: xd.quote_grounding?.status || "NO_SNAPSHOT",
        evidence_passages: passages
      };
    });
    return {
      claim_id: `CLM-${String(idx + 1).padStart(3, "0")}`,
      claim_text: c.claim_text,
      cited_ids: c.cited_ids,
      cited_cards: citedCards,
      has_numbers: c.has_numbers
    };
  });
}
