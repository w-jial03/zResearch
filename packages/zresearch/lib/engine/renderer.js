/**
 * Unified Monochrome Technical Spec-Sheet HTML Renderer (ZR-WF-001 v1.4 — Node ESM)
 * Zero external dependencies.
 *
 * Features:
 * - Zero nested <button> inline Markdown parser (supports multi-ID [S2-001, S2-002] citations)
 * - Attention Weight Allocation bar with instant monochrome hover tooltips (S1..S9)
 * - Clean non-crushing tables & Part III interactive stage/depth filter + 6-col index + Evidence & XDOM Cards
 * - Interactive [S*-###] and [XD-###] citation drawer with verbatim quotes, deep-read notes & SHA-256 snapshot seal
 */

import fs from "node:fs";
import path from "node:path";
import { APPENDIX_MARKER, STAGE_REGISTRY } from "../shared/constants.js";
import { PART2_HEADING_BODY_RE } from "./grounding.js";
import { writeTextAtomic } from "./store.js";

function esc(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function slugify(text, counter) {
  let base = String(text || "").replace(/[^a-zA-Z0-9\u4e00-\u9fff]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
  if (!base) base = "sec";
  const idx = (counter[base] || 0) + 1;
  counter[base] = idx;
  return idx === 1 ? base : `${base}-${idx}`;
}

function formatSourceDisplay(source) {
  const src = String(source || "").trim();
  if (!src) return { href: "", label: "" };
  if (/^https?:\/\//i.test(src)) {
    let label = src;
    try {
      const parsed = new URL(src);
      const host = parsed.hostname.replace(/^www\./, "");
      const p = parsed.pathname.replace(/\/+$/, "");
      if (host) {
        if (p && p.length <= 34) label = host + p;
        else if (p) {
          const parts = p.split("/").filter(Boolean);
          let tail = parts.slice(0, 2).join("/");
          if (tail.length > 30) tail = tail.slice(0, 27) + "…";
          label = `${host}/${tail}${parts.length > 2 ? "/…" : ""}`;
        } else {
          label = host;
        }
      }
    } catch {}
    if (label.length > 52) label = label.slice(0, 49) + "…";
    return { href: src, label };
  }
  return { href: "", label: src };
}

function tierBadge(tok) {
  const map = {
    VERIFIED_FACT: "badge badge-solid",
    INFERRED_HYPOTHESIS: "badge badge-outline",
    LAB_CHECK_REQUIRED: "badge badge-dashed",
    CORE: "badge badge-solid",
    SUPPORT: "badge badge-outline",
    SCAN: "badge badge-dashed",
    DEEP: "badge badge-solid",
    SNIPPET: "badge badge-outline",
    DEGRADED: "badge badge-dashed"
  };
  return `<span class="${map[tok] || "badge"}">${esc(tok)}</span>`;
}

function citeChipHtml(cid, validExtIds) {
  if (validExtIds.has(cid)) {
    return `<button type="button" class="cite-chip" data-cid="${esc(cid)}" title="点击查看证据 ${esc(cid)}">[${esc(cid)}]</button>`;
  }
  return `<span class="cite-chip cite-missing">[${esc(cid)}]</span>`;
}

const MULTI_CITE_EXACT_RE = /^\[((?:S\d+-\d+|S\*-\d+|XD-\d+)(?:\s*[,;、]\s*(?:S\d+-\d+|S\*-\d+|XD-\d+))*)\]$/;
const MULTI_CITE_GLOBAL_RE = /\[((?:S\d+-\d+|S\*-\d+|XD-\d+)(?:\s*[,;、]\s*(?:S\d+-\d+|S\*-\d+|XD-\d+))*)\]/g;

function stripMdInline(text) {
  return String(text || "")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "$1")
    .trim();
}

function renderCiteGroup(inner, validExtIds) {
  return inner.split(/\s*[,;、]\s*/).filter(Boolean).map((cid) => citeChipHtml(cid, validExtIds)).join(" ");
}

function styleSemanticToken(raw, validExtIds, inCode = true) {
  const stripped = String(raw || "").trim();
  const mCite = stripped.match(MULTI_CITE_EXACT_RE);
  if (mCite) return renderCiteGroup(mCite[1], validExtIds);

  const mLoc = stripped.match(/^\[LOCAL:([^\]\s]+)\]$/);
  if (mLoc) return `<span class="local-chip">LOCAL · ${esc(mLoc[1])}</span>`;

  if (["VERIFIED_FACT", "INFERRED_HYPOTHESIS", "LAB_CHECK_REQUIRED", "CORE", "SUPPORT", "SCAN", "DEEP", "SNIPPET", "DEGRADED"].includes(stripped)) {
    return tierBadge(stripped);
  }
  if (["P0", "P1", "P2", "CONFIRMED", "REVISED", "REFUTED"].includes(stripped)) {
    const cls = (stripped === "P0" || stripped === "CONFIRMED") ? "badge badge-solid" : ((stripped === "P1" || stripped === "REVISED") ? "badge badge-outline" : "badge badge-dashed");
    return `<span class="${cls}">${esc(stripped)}</span>`;
  }
  if (["GAP", "CONFLICT", "OPPORTUNITY", "RISK", "CONTRADICTION", "FALSIFICATION", "BLIND_SPOT", "M2_MIGRATION"].includes(stripped)) {
    return `<span class="badge badge-dim">${esc(stripped)}</span>`;
  }
  if (/^\[(L-\d+|X-\d+|C-\d+)\]$/.test(stripped)) {
    return `<span class="badge badge-outline">${esc(stripped)}</span>`;
  }
  return inCode ? `<code>${esc(raw)}</code>` : esc(raw);
}

export function renderInline(text, validExtIds) {
  const codeTokens = [];
  const htmlTokens = [];
  const holdHtml = (snippet) => {
    htmlTokens.push(snippet);
    return `\u0000HTML${htmlTokens.length - 1}\u0000`;
  };

  let s = String(text ?? "").replace(/`([^`]+)`/g, (_m, inner) => {
    codeTokens.push(inner);
    return `\u0000CODE${codeTokens.length - 1}\u0000`;
  });
  s = esc(s);

  // Markdown links
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_m, lbl, url) =>
    holdHtml(`<a class="ext-link" href="${url}" target="_blank" rel="noopener noreferrer">${lbl}</a>`)
  );

  // Bare URLs
  s = s.replace(/(https?:\/\/[^\s<>()]+)/g, (rawUrl) => {
    let u = rawUrl;
    let trail = "";
    while (u && ".,;:)".includes(u[u.length - 1])) {
      trail = u[u.length - 1] + trail;
      u = u.slice(0, -1);
    }
    if (!u) return rawUrl;
    return holdHtml(`<a class="ext-link" href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`) + trail;
  });

  // Emphasis
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>");

  // Citations (single & multi-ID), local refs, certainty tags BEFORE restoring code tokens (prevents nested <button>)
  s = s.replace(MULTI_CITE_GLOBAL_RE, (_m, inner) => holdHtml(renderCiteGroup(inner, validExtIds)));
  s = s.replace(/\[LOCAL:([^\]\s]+)\]/g, (_m, ref) => holdHtml(`<span class="local-chip">LOCAL · ${ref}</span>`));
  s = s.replace(/\b(VERIFIED_FACT|INFERRED_HYPOTHESIS|LAB_CHECK_REQUIRED)\b/g, (_m, tok) => holdHtml(tierBadge(tok)));

  // Restore code & held HTML tokens
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx) => styleSemanticToken(codeTokens[Number(idx)], validExtIds, true));
  s = s.replace(/\u0000HTML(\d+)\u0000/g, (_m, idx) => htmlTokens[Number(idx)]);
  return s;
}

function splitTableRow(line) {
  let inner = line.trim();
  if (inner.startsWith("|")) inner = inner.slice(1);
  if (inner.endsWith("|") && !inner.endsWith("\\|")) inner = inner.slice(0, -1);
  const cells = [];
  let cur = "";
  let inCode = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "\\" && i + 1 < inner.length && inner[i + 1] === "|") {
      cur += "|";
      i++;
      continue;
    }
    if (ch === "`") {
      inCode = !inCode;
      cur += ch;
      continue;
    }
    if (ch === "|" && !inCode) {
      cells.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function markdownToHtml(mdText, validExtIds) {
  const cleaned = String(mdText || "").replace(/<!--[\s\S]*?-->/g, "");
  const lines = cleaned.split(/\r?\n/);
  const out = [];
  const toc = [];
  const partAnchors = {};
  const slugCounter = {};
  let docTitle = "";
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const stripped = line.trim();
    if (!stripped) { i++; continue; }

    if (stripped.startsWith("```")) {
      const lang = stripped.slice(3).trim();
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      const attr = lang ? ` data-lang="${esc(lang)}"` : "";
      out.push(`<pre class="code-block"${attr}><code>${esc(buf.join("\n"))}</code></pre>`);
      continue;
    }

    if (/^[-*_]{3,}$/.test(stripped)) {
      out.push('<hr class="rule" />');
      i++;
      continue;
    }

    const hm = stripped.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (hm) {
      const lvl = hm[1].length;
      const rawTitle = hm[2];
      const plainTitle = stripMdInline(rawTitle);
      if (lvl === 1 && !docTitle) {
        docTitle = plainTitle || rawTitle;
        i++;
        continue;
      }
      const effLvl = lvl === 1 ? 2 : lvl;
      const sid = slugify(plainTitle || rawTitle, slugCounter);
      if (effLvl === 2) {
        if (/Part\s*(I|1)\b|领域调研/i.test(plainTitle) && !partAnchors.part1) partAnchors.part1 = sid;
        else if (PART2_HEADING_BODY_RE.test(plainTitle) && !partAnchors.part2) partAnchors.part2 = sid;
        else if (/Part\s*(III|3)\b|附录|证据原文库/i.test(plainTitle) && !partAnchors.part3) partAnchors.part3 = sid;
      }
      const isPart = effLvl === 2 && /^Part\s+(I|II|III|1|2|3)\b/i.test(plainTitle);
      if (effLvl === 2 || effLvl === 3) toc.push({ level: effLvl, id: sid, title: plainTitle || rawTitle, isPart });
      out.push(`<h${effLvl} id="${sid}"${isPart ? ' class="part-heading"' : ""}>${renderInline(rawTitle, validExtIds)}</h${effLvl}>`);
      i++;
      continue;
    }

    if (stripped.startsWith(">")) {
      const bq = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        bq.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      out.push(`<blockquote class="callout">${bq.map((x) => renderInline(x, validExtIds)).join("<br />")}</blockquote>`);
      continue;
    }

    if (stripped.includes("|") && i + 1 < lines.length && /^\|?[\s:-]+\|[\s|:-]+$/.test(lines[i + 1].trim())) {
      const headers = splitTableRow(stripped);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      const tbl = ['<div class="table-wrap"><table class="spec-table"><thead><tr>'];
      for (const h of headers) tbl.push(`<th>${renderInline(h, validExtIds)}</th>`);
      tbl.push("</tr></thead><tbody>");
      for (const row of rows) {
        tbl.push("<tr>");
        for (let c = 0; c < headers.length; c++) {
          tbl.push(`<td>${renderInline(row[c] ?? "", validExtIds)}</td>`);
        }
        tbl.push("</tr>");
      }
      tbl.push("</tbody></table></div>");
      out.push(tbl.join(""));
      continue;
    }

    if (/^[-*]\s+/.test(stripped)) {
      const items = [];
      while (i < lines.length && lines[i].trim()) {
        const lm = lines[i].match(/^(\s*)[-*]\s+(.*)$/);
        if (!lm) break;
        const cls = lm[1].length >= 2 ? ' class="sub-item"' : "";
        const cb = lm[2].match(/^\[([ xX])\]\s+(.*)$/);
        if (cb) {
          const checked = cb[1].toLowerCase() === "x";
          items.push(`<li${cls}><span class="chk ${checked ? "checked" : ""}">${checked ? "✓" : ""}</span> ${renderInline(cb[2], validExtIds)}</li>`);
        } else {
          items.push(`<li${cls}>${renderInline(lm[2], validExtIds)}</li>`);
        }
        i++;
      }
      out.push(`<ul class="spec-list">${items.join("")}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(stripped)) {
      const items = [];
      while (i < lines.length) {
        const om = lines[i].trim().match(/^\d+\.\s+(.*)$/);
        if (!om) break;
        items.push(`<li>${renderInline(om[1], validExtIds)}</li>`);
        i++;
      }
      out.push(`<ol class="spec-olist">${items.join("")}</ol>`);
      continue;
    }

    const para = [stripped];
    i++;
    while (i < lines.length) {
      const nxt = lines[i].trim();
      if (!nxt || nxt.startsWith("#") || nxt.startsWith(">") || nxt.startsWith("```") || /^[-*]\s+/.test(nxt) || /^\d+\.\s+/.test(nxt) || /^[-*_]{3,}$/.test(nxt)) break;
      if (nxt.includes("|") && i + 1 < lines.length && /^\|?[\s:-]+\|[\s|:-]+$/.test(lines[i + 1].trim())) break;
      para.push(nxt);
      i++;
    }
    out.push(`<p>${renderInline(para.join(" "), validExtIds)}</p>`);
  }

  return { docTitle, bodyHtml: out.join("\n"), toc, partAnchors };
}

function stageTipAttrs(st, wi, stageCounts, stageDeepCounts) {
  const meta = STAGE_REGISTRY[st] || { short: st, name: st, channels: "自定义检索信源" };
  const tier = wi?.tier || "SUPPORT";
  const weight = wi?.weight ?? 2;
  const share = wi?.share ?? 0;
  const quota = wi?.quota ?? 0;
  const dquota = wi?.deep_quota ?? 0;
  const cnt = stageCounts[st] || 0;
  const dcnt = stageDeepCounts[st] || 0;
  const stats = quota ? `实采 ${cnt}/${quota} 条 · 深读 ${dcnt}/${dquota} 条` : `实采 ${cnt} 条 · 深读 ${dcnt} 条`;
  const title = `${st} · ${meta.name} | ${tier} (w=${weight}, ${Math.round(share * 100)}%) | ${stats} | ${meta.channels}`;
  return ` data-tip-stage="${esc(st)}" data-tip-name="${esc(meta.name)}" data-tip-tier="${esc(tier)}" data-tip-meta="${esc(`${tier} · w=${weight} · 注意力占比 ${Math.round(share * 100)}%`)}" data-tip-stats="${esc(stats)}" data-tip-channels="${esc(meta.channels)}" title="${esc(title)}" tabindex="0"`;
}

function buildWeightStripHtml(state, evidence) {
  const sw = state.stage_weights || {};
  const stages = state.active_stages || [];
  if (stages.length === 0) return "";
  const stageCounts = {};
  const stageDeepCounts = {};
  for (const e of (evidence || [])) {
    stageCounts[e.stage] = (stageCounts[e.stage] || 0) + 1;
    if (e.read_depth === "deep") stageDeepCounts[e.stage] = (stageDeepCounts[e.stage] || 0) + 1;
  }

  const segs = [];
  const legend = [];
  for (const st of stages) {
    const wi = sw[st] || { weight: 2, tier: "SUPPORT", share: 1 / stages.length };
    const tier = wi.tier || "SUPPORT";
    const cls = tier === "CORE" ? "w-seg w-core" : (tier === "SUPPORT" ? "w-seg w-support" : "w-seg w-scan");
    const pillCls = tier === "CORE" ? "pill-core" : (tier === "SUPPORT" ? "pill-support" : "pill-scan");
    const attrs = stageTipAttrs(st, wi, stageCounts, stageDeepCounts);
    segs.push(`<div class="has-stage-tip ${cls}" style="flex:${wi.weight || 1};"${attrs}>${esc(st)} ${Math.round((wi.share || 0) * 100)}%</div>`);
    legend.push(`<span class="w-pill has-stage-tip ${pillCls}"${attrs}>${esc(st)} · ${esc(tier)}</span>`);
  }
  return `<div class="weight-strip"><div class="weight-head"><span>ATTENTION WEIGHT ALLOCATION · PROFILE: ${esc(String(state.weight_profile || "balanced").toUpperCase())}</span><span>悬停阶段查看说明 · CORE (SOLID) · SUPPORT (GRAY) · SCAN (HATCHED)</span></div><div class="weight-bar">${segs.join("")}</div><div class="weight-legend">${legend.join("")}</div></div>`;
}

function buildPart3Html(state, evidence, cross, validExtIds, xdomCards = []) {
  const sw = state.stage_weights || {};
  const stages = state.active_stages || [];
  const evList = evidence || [];
  const crossList = cross || [];
  const xdList = xdomCards || [];

  const stageCounts = {};
  const stageDeepCounts = {};
  const depthCounts = { deep: xdList.length, degraded: 0, snippet: 0 };
  for (const e of evList) {
    stageCounts[e.stage] = (stageCounts[e.stage] || 0) + 1;
    if (e.read_depth === "deep") {
      stageDeepCounts[e.stage] = (stageDeepCounts[e.stage] || 0) + 1;
      depthCounts.deep += 1;
    } else if (e.degraded_reason) {
      depthCounts.degraded += 1;
    } else {
      depthCounts.snippet += 1;
    }
  }

  const stBtns = [`<button type="button" class="flt-btn active" data-flt-stage="ALL">ALL (${evList.length + xdList.length})</button>`];
  for (const st of stages) {
    const meta = STAGE_REGISTRY[st] || { short: st };
    const wi = sw[st] || { weight: 2, tier: "SUPPORT", share: 0 };
    const attrs = stageTipAttrs(st, wi, stageCounts, stageDeepCounts);
    stBtns.push(`<button type="button" class="flt-btn has-stage-tip" data-flt-stage="${esc(st)}"${attrs}>${esc(st)} ${esc(meta.short)} (${stageCounts[st] || 0})</button>`);
  }
  if (xdList.length > 0) {
    stBtns.push(`<button type="button" class="flt-btn" data-flt-stage="XDOM" title="跨领域同构启发卡片 (INFERRED_HYPOTHESIS)">XDOM 跨领域 (${xdList.length})</button>`);
  }

  const dpBtns = [
    '<button type="button" class="flt-btn active" data-flt-depth="ALL">全部纵深</button>',
    `<button type="button" class="flt-btn" data-flt-depth="deep">DEEP (${depthCounts.deep})</button>`
  ];
  if (depthCounts.degraded > 0) dpBtns.push(`<button type="button" class="flt-btn" data-flt-depth="degraded">DEGRADED (${depthCounts.degraded})</button>`);
  if (depthCounts.snippet > 0) dpBtns.push(`<button type="button" class="flt-btn" data-flt-depth="snippet">SNIPPET (${depthCounts.snippet})</button>`);

  const parts = [
    '<hr class="rule" />',
    '<h2 id="part-iii-appendix" class="part-heading">Part III · 证据原文库与待人工核验清单（系统自动生成）</h2>',
    '<div class="filter-bar" id="evFilterBar">',
    `  <div class="flt-row"><span class="flt-label">STAGE</span><div class="flt-group">${stBtns.join("")}</div></div>`,
    `  <div class="flt-row"><span class="flt-label">DEPTH</span><div class="flt-group">${dpBtns.join("")}</div></div>`,
    '</div>',
    '<h3 id="part-iii-index">A. 检索源权重与证据索引（D1）</h3>',
    '<div class="table-wrap"><table class="spec-table ev-index-table"><thead><tr>',
    '  <th class="col-nowrap">ID</th><th class="col-nowrap">阶段 / 级别</th><th class="col-nowrap">纵深</th><th>标题与来源</th><th class="col-nowrap col-num">RCS</th><th class="col-nowrap">日期</th>',
    '</tr></thead><tbody>'
  ];

  for (const st of stages) {
    const wi = sw[st] || { weight: 2, tier: "SUPPORT", share: 0 };
    const attrs = stageTipAttrs(st, wi, stageCounts, stageDeepCounts);
    const stItems = evList.filter((e) => e.stage === st);
    if (stItems.length === 0) {
      const gap = state.stage_gaps?.[st] || "无记录";
      parts.push(`<tr class="ev-filterable" data-stage="${esc(st)}" data-depth="gap"><td class="col-nowrap">-</td><td class="col-nowrap"><span class="st-tag has-stage-tip"${attrs}>${esc(st)}</span> ${tierBadge(wi.tier)}</td><td class="col-nowrap">-</td><td class="ev-gap-cell"><em>阶段缺口：${esc(gap)}</em></td><td class="col-nowrap col-num">-</td><td class="col-nowrap">-</td></tr>`);
      continue;
    }
    for (const e of stItems) {
      const dpKey = e.read_depth === "deep" ? "deep" : (e.degraded_reason ? "degraded" : "snippet");
      const { href, label } = formatSourceDisplay(e.source);
      const srcHtml = href
        ? `<a class="ext-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`
        : `<span>${esc(label || "-")}</span>`;
      const authHtml = e.authority ? ` <span class="ev-auth">· ${esc(e.authority)}</span>` : "";
      const snapHtml = e.snapshot_sha256 ? ` <span class="snap-chip" title="内容寻址快照 SHA-256: ${esc(e.snapshot_sha256)}">SHA:${esc(e.snapshot_sha256.slice(0, 8))}</span>` : "";
      parts.push(`<tr class="ev-filterable" data-stage="${esc(st)}" data-depth="${dpKey}"><td class="col-nowrap">${citeChipHtml(e.id, validExtIds)}</td><td class="col-nowrap"><span class="st-tag has-stage-tip"${attrs}>${esc(st)}</span> ${tierBadge(wi.tier)}</td><td class="col-nowrap">${tierBadge(dpKey.toUpperCase())}</td><td><div class="ev-tbl-title">${esc(e.title)}</div><div class="ev-tbl-sub">${srcHtml}${authHtml}${snapHtml}</div></td><td class="col-nowrap col-num mono-val">${esc(e.rcs_score)}/10</td><td class="col-nowrap mono-val">${esc(e.date || "-")}</td></tr>`);
    }
  }
  for (const xd of xdList) {
    const { href, label } = formatSourceDisplay(xd.source);
    const srcHtml = href
      ? `<a class="ext-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`
      : `<span>${esc(label || "-")}</span>`;
    const authHtml = (xd.authority || xd.source_domain) ? ` <span class="ev-auth">· ${esc(xd.authority || xd.source_domain)}</span>` : "";
    const snapHtml = xd.snapshot_sha256 ? ` <span class="snap-chip" title="内容寻址快照 SHA-256: ${esc(xd.snapshot_sha256)}">SHA:${esc(xd.snapshot_sha256.slice(0, 8))}</span>` : "";
    parts.push(`<tr class="ev-filterable" data-stage="XDOM" data-depth="deep"><td class="col-nowrap">${citeChipHtml(xd.id, validExtIds)}</td><td class="col-nowrap"><span class="st-tag">XDOM</span> ${tierBadge("INFERRED_HYPOTHESIS")}</td><td class="col-nowrap">${tierBadge("DEEP")}</td><td><div class="ev-tbl-title">[跨领域 · ${esc(xd.source_domain)}] ${esc(xd.mechanism_title)}</div><div class="ev-tbl-sub">${srcHtml}${authHtml}${snapHtml}</div></td><td class="col-nowrap col-num mono-val">${esc(xd.rcs_score)}/10</td><td class="col-nowrap mono-val">${esc(xd.date || "-")}</td></tr>`);
  }
  parts.push("</tbody></table></div>");

  parts.push('<h3 id="part-iii-cards">B. 关键原文逐字摘录与深读卡片（Quotes &amp; Deep-Read Cards）</h3><div class="ev-cards">');
  for (const e of evList) {
    const st = e.stage;
    const wi = sw[st] || { weight: 2, tier: "SUPPORT", share: 0 };
    const meta = STAGE_REGISTRY[st] || { short: st };
    const attrs = stageTipAttrs(st, wi, stageCounts, stageDeepCounts);
    const dpKey = e.read_depth === "deep" ? "deep" : (e.degraded_reason ? "degraded" : "snippet");
    const { href, label } = formatSourceDisplay(e.source);
    const srcLink = href
      ? `<a class="ext-link ev-card-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`
      : `<span class="ev-card-link">${esc(label || "-")}</span>`;
    const snapBadge = e.snapshot_sha256
      ? `<span class="snap-chip" title="内容寻址原文快照 SHA-256: ${esc(e.snapshot_sha256)}">SNAPSHOT ${esc(e.snapshot_sha256.slice(0, 8))}</span>`
      : "";

    const rows = [];
    if (e.read_depth === "deep") {
      if (e.method_details) rows.push(["核心机制 / 条款", e.method_details]);
      if (e.key_metrics) rows.push(["定量指标 / 参数", e.key_metrics]);
      if (e.limitations) rows.push(["局限与边界", e.limitations]);
    } else if (e.degraded_reason) {
      rows.push(["深读降级说明", e.degraded_reason]);
    } else if (e.summary) {
      rows.push(["要点摘要", e.summary]);
    }

    const specHtml = rows.length > 0
      ? `<div class="ev-card-specs">${rows.map(([k, v]) => `<div class="ev-spec-row"><div class="ev-spec-k">${esc(k)}</div><div class="ev-spec-v">${renderInline(v, validExtIds)}</div></div>`).join("")}</div>`
      : "";

    parts.push(`<article class="ev-card ev-filterable" id="card-${esc(e.id)}" data-stage="${esc(st)}" data-depth="${dpKey}"><div class="ev-card-head"><div class="ev-card-badges">${citeChipHtml(e.id, validExtIds)} ${tierBadge(dpKey.toUpperCase())} <span class="st-tag has-stage-tip"${attrs}>${esc(st)} · ${esc(meta.short)}</span> ${snapBadge} <span class="ev-card-meta">RCS ${esc(e.rcs_score)}/10 · ${esc(e.date || "-")}</span></div>${srcLink}</div><div class="ev-card-title">${esc(e.title)}</div><blockquote class="ev-card-quote">${esc(e.quote)}</blockquote>${specHtml}</article>`);
  }
  for (const xd of xdList) {
    const { href, label } = formatSourceDisplay(xd.source);
    const srcLink = href
      ? `<a class="ext-link ev-card-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`
      : `<span class="ev-card-link">${esc(label || "-")}</span>`;
    const snapBadge = xd.snapshot_sha256
      ? `<span class="snap-chip" title="内容寻址原文快照 SHA-256: ${esc(xd.snapshot_sha256)}">SNAPSHOT ${esc(xd.snapshot_sha256.slice(0, 8))}</span>`
      : "";
    const pIdsText = (xd.primary_ev_ids || []).map((x) => `[${x}]`).join(" ");
    const xdRows = [
      ["对应本领域瓶颈", `${xd.target_bottleneck || ""}${pIdsText ? " " + pIdsText : ""}`],
      ["结构同构映射", xd.isomorphic_mapping || ""],
      ["迁移假设", xd.transfer_hypothesis || ""],
      ["失效边界", xd.mismatch_bounds || ""]
    ].filter(([, v]) => String(v || "").trim());
    const specHtml = xdRows.length > 0
      ? `<div class="ev-card-specs">${xdRows.map(([k, v]) => `<div class="ev-spec-row"><div class="ev-spec-k">${esc(k)}</div><div class="ev-spec-v">${renderInline(v, validExtIds)}</div></div>`).join("")}</div>`
      : "";
    parts.push(`<article class="ev-card ev-filterable" id="card-${esc(xd.id)}" data-stage="XDOM" data-depth="deep"><div class="ev-card-head"><div class="ev-card-badges">${citeChipHtml(xd.id, validExtIds)} ${tierBadge("INFERRED_HYPOTHESIS")} <span class="st-tag">XDOM · ${esc(xd.source_domain)}</span> ${snapBadge} <span class="ev-card-meta">RCS ${esc(xd.rcs_score)}/10 · ${esc(xd.date || "-")}</span></div>${srcLink}</div><div class="ev-card-title">[跨领域 · ${esc(xd.source_domain)}] ${esc(xd.mechanism_title)}</div><blockquote class="ev-card-quote">${esc(xd.quote)}</blockquote>${specHtml}</article>`);
  }
  parts.push("</div>");

  parts.push('<h3 id="part-iii-checklist">C. 待人工核验清单（Verification Gap Checklist）</h3>');
  const chks = [];
  for (const [st, reason] of Object.entries(state.stage_gaps || {}).sort()) {
    chks.push(`<li><span class="chk"></span> <strong>阶段缺口 <code>${esc(st)}</code></strong>：${renderInline(reason, validExtIds)}</li>`);
  }
  for (const xd of xdList) {
    chks.push(`<li><span class="chk"></span> <strong>跨领域启发验证 ${citeChipHtml(xd.id, validExtIds)}</strong> ${tierBadge("INFERRED_HYPOTHESIS")}（${esc(xd.source_domain)}）：验证「${renderInline(xd.transfer_hypothesis, validExtIds)}」在失效边界「${renderInline(xd.mismatch_bounds, validExtIds)}」下的可行性</li>`);
  }
  for (const e of evList) {
    if (e.degraded_reason) {
      chks.push(`<li><span class="chk"></span> <strong>深读降级 ${citeChipHtml(e.id, validExtIds)}</strong>（${esc(e.title)}）：${renderInline(e.degraded_reason, validExtIds)}（建议人工补充查阅全文）</li>`);
    }
  }
  if (state.mode === "M2") {
    for (const c of crossList) {
      if (c.tier === "INFERRED_HYPOTHESIS" || c.tier === "LAB_CHECK_REQUIRED") {
        const extChips = (c.ext_ids || []).map((x) => citeChipHtml(x, validExtIds)).join(" ");
        const locChips = (c.local_refs || []).map((x) => `<span class="local-chip">LOCAL · ${esc(x)}</span>`).join(" ");
        const vstep = c.verify_step ? `<div class="chk-sub">建议验证动作：${renderInline(c.verify_step, validExtIds)}</div>` : "";
        chks.push(`<li><span class="chk"></span> <span class="badge badge-outline">[${esc(c.id)}]</span> ${tierBadge(c.tier)} ${styleSemanticToken(c.priority, validExtIds, false)}：${renderInline(c.finding, validExtIds)}<div class="chk-sub">锚点：${extChips} ↔ ${locChips}</div>${vstep}</li>`);
      }
    }
  }
  chks.push('<li><span class="chk"></span> 抽查正文中高权重核心源（<span class="badge badge-solid">CORE</span>）的关键指标与上方原文摘录是否一致。</li>');
  if (state.mode === "M2") {
    chks.push('<li><span class="chk"></span> 核对 Part II 中 <span class="badge badge-solid">P0</span> 优先改造项与团队实际算力/排期约束。</li>');
  }
  parts.push(`<div class="checklist-box"><ul class="chk-list">${chks.join("")}</ul></div>`);

  return {
    html: parts.join("\n"),
    tocAdd: [
      { level: 2, id: "part-iii-appendix", title: "Part III · 证据原文库与待人工核验清单", isPart: true },
      { level: 3, id: "part-iii-index", title: "A. 检索源权重与证据索引（D1）", isPart: false },
      { level: 3, id: "part-iii-cards", title: "B. 关键原文逐字摘录与深读卡片", isPart: false },
      { level: 3, id: "part-iii-checklist", title: "C. 待人工核验清单", isPart: false }
    ],
    anchor: "part-iii-appendix"
  };
}

export function renderUnifiedReport(runDir, state, evidence, verifySummary, cross = [], xdomCards = []) {
  const outDir = state.outputs_dir;
  const mdPath = path.join(outDir, "report.md");
  const htmlPath = path.join(outDir, "report.html");
  if (!fs.existsSync(mdPath)) return null;

  const mdText = fs.readFileSync(mdPath, "utf8");
  const evMap = Object.fromEntries((evidence || []).map((e) => [e.id, e]));
  for (const xd of (xdomCards || [])) {
    evMap[xd.id] = {
      id: xd.id,
      stage: "XDOM",
      title: `[跨领域 · ${xd.source_domain}] ${xd.mechanism_title}`,
      source: xd.source,
      date: xd.date || "",
      authority: xd.authority || xd.source_domain,
      rcs_score: xd.rcs_score,
      read_depth: "deep",
      quote: xd.quote,
      method_details: `同构映射：${xd.isomorphic_mapping}`,
      key_metrics: `迁移假设 (INFERRED_HYPOTHESIS)：${xd.transfer_hypothesis}`,
      limitations: `失效边界：${xd.mismatch_bounds}`,
      snapshot_sha256: xd.snapshot_sha256 || "",
      quote_grounding: xd.quote_grounding || null,
      rcs_breakdown: xd.rcs_breakdown || null
    };
  }
  const validExtIds = new Set(Object.keys(evMap));

  const markerIdx = mdText.indexOf(APPENDIX_MARKER);
  let docTitle, bodyHtml, toc, partAnchors;
  if (markerIdx !== -1) {
    const mainMd = mdText.slice(0, markerIdx).trimEnd();
    const parsed = markdownToHtml(mainMd, validExtIds);
    const p3 = buildPart3Html(state, evidence, cross, validExtIds, xdomCards);
    docTitle = parsed.docTitle;
    bodyHtml = `${parsed.bodyHtml}\n${p3.html}`;
    toc = [...parsed.toc, ...p3.tocAdd];
    partAnchors = { ...parsed.partAnchors, part3: p3.anchor };
  } else {
    const parsed = markdownToHtml(mdText, validExtIds);
    docTitle = parsed.docTitle;
    bodyHtml = parsed.bodyHtml;
    toc = parsed.toc;
    partAnchors = parsed.partAnchors;
  }

  const headingTitle = docTitle || state.topic || "zResearch Report";
  const tocHtml = toc.length > 0
    ? toc.map((it) => `<li class="lvl-${it.level}${it.isPart ? " is-part" : ""}"><a href="#${esc(it.id)}">${esc(it.title)}</a></li>`).join("\n")
    : '<li><a href="#">Overview</a></li>';

  if (!partAnchors.part1 && bodyHtml.trim()) {
    partAnchors.part1 = "part-i-start";
  }

  const navLinks = [];
  if (partAnchors.part1) navLinks.push(`<a class="nav-tab" href="#${esc(partAnchors.part1)}">Part I · 领域调研</a>`);
  if (partAnchors.part2) navLinks.push(`<a class="nav-tab" href="#${esc(partAnchors.part2)}">Part II · 演进建议</a>`);
  if (partAnchors.part3) navLinks.push(`<a class="nav-tab" href="#${esc(partAnchors.part3)}">Part III · 证据与核验</a>`);
  if (navLinks.length === 0) navLinks.push('<a class="nav-tab" href="#">TOP</a>');

  const modeLabel = state.mode === "M1" ? "M1 (空目录探索)" : "M2 (项目演进对标)";
  const depthTag = String(state.depth || "standard").toUpperCase()
    + (state.critic_enabled ? " · R1" : "")
    + (state.cross_domain ? " + XDOM" : "");
  const topicShort = state.topic.length > 32 ? state.topic.slice(0, 32) + "…" : state.topic;
  const stageNames = {
    ...Object.fromEntries(Object.entries(STAGE_REGISTRY).map(([k, v]) => [k, v.short])),
    XDOM: "跨领域同构启发 (INFERRED_HYPOTHESIS)"
  };
  const sealShort = state.manifest_seal ? `SHA256:${state.manifest_seal.slice(0, 12)}` : `${evidence.length} CARDS`;

  const htmlOut = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(`${state.topic || "Report"} · zResearch Technical Report`)}</title>
  <style>
    :root {
      --desk: #ebebeb; --paper: #ffffff; --surface: #f7f7f7; --surface-alt: #eeeeee;
      --ink: #0d0d0d; --ink-2: #2b2b2b; --muted: #5a5a5a; --faint: #8a8a8a;
      --line: #d8d8d8; --line-strong: #0d0d0d;
      --sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Helvetica Neue", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif;
      --mono: "SF Mono", "JetBrains Mono", "Fira Code", ui-monospace, Menlo, Consolas, monospace;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html { scroll-behavior: smooth; }
    html, body { background: var(--desk); color: var(--ink); font-family: var(--sans); font-size: 14px; line-height: 1.72; -webkit-font-smoothing: antialiased; }
    .topbar { position: sticky; top: 0; z-index: 60; background: rgba(255,255,255,0.96); backdrop-filter: blur(8px); border-bottom: 1px solid var(--line-strong); padding: 8px 20px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .topbar-left { display: flex; align-items: center; gap: 10px; }
    .doc-stamp { font-family: var(--mono); font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; padding: 3px 8px; background: var(--ink); color: var(--paper); }
    .doc-sub { font-family: var(--mono); font-size: 10.5px; color: var(--muted); letter-spacing: 0.04em; }
    .nav-group { display: inline-flex; border: 1px solid var(--ink); background: var(--paper); }
    .nav-tab, .print-btn { font-family: var(--mono); font-size: 10.5px; letter-spacing: 0.04em; text-decoration: none; color: var(--ink); padding: 5px 10px; border: none; background: transparent; cursor: pointer; }
    .nav-tab + .nav-tab { border-left: 1px solid var(--ink); }
    .nav-tab:hover, .print-btn:hover { background: var(--surface-alt); }
    .print-btn { border: 1px solid var(--ink); background: var(--paper); margin-left: 6px; }
    .desk { padding: 24px 18px 48px; display: flex; justify-content: center; }
    .sheet { width: 100%; max-width: 1240px; background: var(--paper); border: 1.5px solid var(--line-strong); box-shadow: 0 10px 32px rgba(0,0,0,0.07); }
    .doc-header { padding: 24px 32px 20px; border-bottom: 1.5px solid var(--line-strong); background: var(--paper); }
    .eyebrow { font-family: var(--mono); font-size: 10px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); margin-bottom: 6px; }
    .doc-title { font-size: 24px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.25; color: var(--ink); margin-bottom: 16px; }
    .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid var(--line-strong); background: var(--surface); }
    .meta-cell { padding: 8px 12px; border-right: 1px solid var(--line); }
    .meta-cell:last-child { border-right: none; }
    .meta-k { display: block; font-family: var(--mono); font-size: 9px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--faint); margin-bottom: 2px; }
    .meta-v { font-family: var(--mono); font-size: 11px; font-weight: 700; color: var(--ink); }
    .weight-strip { margin-top: 12px; border: 1px solid var(--line-strong); padding: 8px 10px; background: var(--paper); }
    .weight-head { display: flex; justify-content: space-between; font-family: var(--mono); font-size: 9px; letter-spacing: 0.06em; color: var(--muted); margin-bottom: 6px; flex-wrap: wrap; gap: 6px; }
    .weight-bar { display: flex; height: 22px; border: 1px solid var(--ink); overflow: hidden; font-family: var(--mono); font-size: 9.5px; font-weight: 700; }
    .w-seg { display: flex; align-items: center; justify-content: center; border-right: 1px solid var(--paper); white-space: nowrap; overflow: hidden; padding: 0 4px; cursor: help; transition: opacity 0.12s ease; }
    .w-seg:hover, .w-seg:focus { opacity: 0.86; outline: none; }
    .w-seg:last-child { border-right: none; }
    .w-core { background: #111111; color: #ffffff; }
    .w-support { background: #d4d4d4; color: #111111; }
    .w-scan { background: repeating-linear-gradient(-45deg, #ffffff, #ffffff 3px, #d0d0d0 3px, #d0d0d0 4.5px); color: #2b2b2b; }
    .weight-legend { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; font-family: var(--mono); font-size: 9.5px; }
    .w-pill { padding: 1px 6px; border: 1px solid var(--line-strong); cursor: help; white-space: nowrap; transition: transform 0.1s ease, box-shadow 0.1s ease; }
    .w-pill:hover, .w-pill:focus { box-shadow: 0 1px 0 var(--ink); transform: translateY(-1px); outline: none; }
    .pill-core { background: #111111; color: #ffffff; }
    .pill-support { background: var(--surface-alt); color: var(--ink); }
    .pill-scan { background: var(--paper); color: var(--muted); border-style: dashed; }
    .spec-tooltip { position: fixed; z-index: 120; width: min(320px, calc(100vw - 24px)); background: var(--paper); border: 1.5px solid var(--ink); box-shadow: 0 10px 28px rgba(0,0,0,0.18); pointer-events: none; opacity: 0; visibility: hidden; transition: opacity 0.1s ease; }
    .spec-tooltip.show { opacity: 1; visibility: visible; }
    .spec-tip-head { background: var(--ink); color: var(--paper); padding: 5px 9px; display: flex; justify-content: space-between; align-items: center; font-family: var(--mono); font-size: 10px; font-weight: 700; letter-spacing: 0.05em; }
    .spec-tip-body { padding: 8px 10px; font-size: 12px; line-height: 1.5; }
    .spec-tip-name { font-weight: 700; color: var(--ink); margin-bottom: 3px; }
    .spec-tip-stats { font-family: var(--mono); font-size: 10.5px; color: var(--ink-2); background: var(--surface); border: 1px solid var(--line); padding: 3px 6px; margin: 5px 0; }
    .spec-tip-ch { font-size: 11.2px; color: var(--muted); }
    .body-grid { display: grid; grid-template-columns: 240px minmax(0, 1fr); }
    .toc-rail { border-right: 1px solid var(--line); padding: 22px 16px; background: var(--surface); }
    .toc-sticky { position: sticky; top: 56px; }
    .toc-head { font-family: var(--mono); font-size: 9.5px; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase; color: var(--muted); padding-bottom: 8px; margin-bottom: 10px; border-bottom: 1px solid var(--line-strong); }
    .toc-list { list-style: none; display: flex; flex-direction: column; gap: 5px; }
    .toc-list a { display: block; text-decoration: none; font-size: 12px; line-height: 1.4; color: var(--ink-2); padding: 2px 4px; border-left: 2px solid transparent; }
    .toc-list a:hover { color: var(--ink); border-left-color: var(--ink); background: var(--surface-alt); }
    .toc-list li.is-part a { font-weight: 700; margin-top: 6px; color: var(--ink); }
    .toc-list li.lvl-3 a { padding-left: 14px; font-size: 11.5px; color: var(--muted); }
    .content-pane { padding: 28px 36px 36px; min-width: 0; scroll-margin-top: 64px; }
    .content-pane h2 { font-size: 16px; font-weight: 700; margin: 28px 0 12px; padding-bottom: 6px; border-bottom: 1px solid var(--line-strong); scroll-margin-top: 64px; }
    .content-pane h2.part-heading { font-size: 17px; padding: 8px 14px; background: var(--ink); color: var(--paper); border-bottom: none; margin-top: 36px; }
    .content-pane h2:first-child { margin-top: 0; }
    .content-pane h3 { font-size: 14.5px; font-weight: 700; margin: 22px 0 10px; color: var(--ink); scroll-margin-top: 64px; }
    .content-pane h4 { font-size: 13.5px; font-weight: 700; margin: 16px 0 6px; color: var(--ink-2); }
    .content-pane h5, .content-pane h6 { font-size: 12.8px; font-weight: 700; margin: 12px 0 4px; color: var(--muted); }
    .content-pane p { margin-bottom: 12px; color: var(--ink-2); }
    .rule { border: none; border-top: 1px solid var(--line); margin: 24px 0; }
    .callout { border-left: 3px solid var(--ink); background: var(--surface); padding: 10px 14px; margin: 14px 0 18px; font-size: 13px; color: var(--ink-2); }
    .spec-list, .spec-olist { margin: 8px 0 16px; padding-left: 20px; color: var(--ink-2); }
    .spec-list li, .spec-olist li { margin-bottom: 7px; }
    .spec-list li.sub-item { margin-left: 18px; list-style-type: circle; }
    .chk { display: inline-flex; width: 13px; height: 13px; border: 1px solid var(--ink); align-items: center; justify-content: center; font-family: var(--mono); font-size: 9px; font-weight: 700; margin-right: 4px; vertical-align: -1px; flex-shrink: 0; }
    .chk.checked { background: var(--ink); color: var(--paper); }
    .table-wrap { overflow-x: auto; margin: 14px 0 20px; border: 1px solid var(--line-strong); }
    table.spec-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    table.spec-table th { font-family: var(--mono); font-size: 10.5px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; text-align: left; padding: 8px 10px; background: var(--surface); border-bottom: 1px solid var(--line-strong); color: var(--ink); white-space: nowrap; }
    table.spec-table td { padding: 8px 10px; border-bottom: 1px solid var(--line); vertical-align: top; color: var(--ink-2); word-break: normal; overflow-wrap: break-word; }
    table.spec-table tbody tr:hover { background: #fafafa; }
    table.spec-table tr:last-child td { border-bottom: none; }
    .col-nowrap { white-space: nowrap; width: 1%; }
    .col-num { text-align: right; }
    .mono-val { font-family: var(--mono); font-size: 11.5px; color: var(--ink); }
    code { font-family: var(--mono); font-size: 11.8px; background: var(--surface); border: 1px solid var(--line); padding: 1px 4px; overflow-wrap: break-word; }
    .code-block { background: var(--surface); border: 1px solid var(--line-strong); padding: 12px 14px; overflow-x: auto; margin: 14px 0; font-family: var(--mono); font-size: 12px; line-height: 1.5; }
    .code-block code { border: none; background: transparent; padding: 0; }
    .ext-link { color: var(--ink); text-decoration: underline; text-underline-offset: 2px; overflow-wrap: anywhere; }
    .cite-chip { appearance: none; display: inline-block; font-family: var(--mono); font-size: 10.5px; font-weight: 700; padding: 0 5px; margin: 0 1px; border: 1px solid var(--ink); background: var(--paper); color: var(--ink); cursor: pointer; vertical-align: 1px; white-space: nowrap; line-height: 1.55; transition: background 0.12s ease, color 0.12s ease; }
    .cite-chip:hover, .cite-chip.active { background: var(--ink); color: var(--paper); }
    .cite-missing { border-style: dashed; color: var(--muted); cursor: default; }
    .local-chip { display: inline-block; font-family: var(--mono); font-size: 10.5px; font-weight: 600; padding: 1px 6px; border: 1px solid var(--ink); background: var(--surface); color: var(--ink); overflow-wrap: anywhere; }
    .badge { display: inline-block; font-family: var(--mono); font-size: 10px; font-weight: 700; letter-spacing: 0.04em; padding: 1px 6px; vertical-align: 1px; white-space: nowrap; line-height: 1.45; }
    .badge-solid { background: var(--ink); color: var(--paper); border: 1px solid var(--ink); }
    .badge-outline { background: var(--paper); color: var(--ink); border: 1px solid var(--ink); }
    .badge-dashed { background: var(--surface); color: var(--ink); border: 1px dashed var(--ink); }
    .badge-dim { background: var(--surface-alt); color: var(--ink); border: 1px solid var(--muted); }
    .snap-chip { display: inline-block; font-family: var(--mono); font-size: 9.5px; font-weight: 600; padding: 0 5px; border: 1px solid var(--line); background: var(--surface); color: var(--muted); white-space: nowrap; }
    .st-tag { display: inline-block; font-family: var(--mono); font-size: 10px; font-weight: 700; padding: 1px 5px; border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink); white-space: nowrap; cursor: help; }
    .filter-bar { border: 1px solid var(--line-strong); background: var(--surface); padding: 10px 12px; margin: 14px 0 18px; display: flex; flex-direction: column; gap: 7px; }
    .flt-row { display: flex; align-items: flex-start; gap: 10px; }
    .flt-label { font-family: var(--mono); font-size: 9.5px; font-weight: 700; letter-spacing: 0.08em; color: var(--muted); padding-top: 3px; min-width: 46px; }
    .flt-group { display: flex; flex-wrap: wrap; gap: 5px; }
    .flt-btn { appearance: none; font-family: var(--mono); font-size: 10px; font-weight: 600; padding: 2px 7px; border: 1px solid var(--line-strong); background: var(--paper); color: var(--ink); cursor: pointer; white-space: nowrap; }
    .flt-btn:hover { background: var(--surface-alt); }
    .flt-btn.active { background: var(--ink); color: var(--paper); }
    .ev-tbl-title { font-weight: 600; color: var(--ink); line-height: 1.45; }
    .ev-tbl-sub { font-size: 11.5px; color: var(--muted); margin-top: 2px; line-height: 1.45; }
    .ev-auth, .ev-gap-cell { color: var(--muted); }
    .ev-cards { display: flex; flex-direction: column; gap: 14px; margin: 12px 0 22px; }
    .ev-card { border: 1px solid var(--line-strong); background: var(--paper); break-inside: avoid; }
    .ev-card-head { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; padding: 7px 12px; background: var(--surface); border-bottom: 1px solid var(--line); }
    .ev-card-badges { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
    .ev-card-meta { font-family: var(--mono); font-size: 10.5px; color: var(--muted); }
    .ev-card-link { font-family: var(--mono); font-size: 10.5px; max-width: 100%; }
    .ev-card-title { padding: 10px 14px 4px; font-size: 13.5px; font-weight: 700; color: var(--ink); line-height: 1.45; }
    .ev-card-quote { margin: 8px 14px 10px; padding: 8px 12px; border-left: 3px solid var(--ink); background: var(--surface); font-size: 12.5px; line-height: 1.6; color: var(--ink-2); }
    .ev-card-specs { border-top: 1px solid var(--line); margin: 0 14px 12px; padding-top: 6px; }
    .ev-spec-row { display: grid; grid-template-columns: 118px minmax(0, 1fr); gap: 10px; padding: 5px 0; border-bottom: 1px dashed var(--line); font-size: 12.5px; line-height: 1.6; }
    .ev-spec-row:last-child { border-bottom: none; padding-bottom: 0; }
    .ev-spec-k { font-family: var(--mono); font-size: 10.5px; font-weight: 700; color: var(--ink); padding-top: 2px; }
    .ev-spec-v { color: var(--ink-2); min-width: 0; overflow-wrap: break-word; }
    .is-hidden { display: none !important; }
    .checklist-box { border: 1px solid var(--line-strong); background: var(--surface); padding: 12px 16px; margin: 12px 0 20px; }
    .chk-list { list-style: none; display: flex; flex-direction: column; gap: 9px; }
    .chk-list li { font-size: 12.8px; color: var(--ink-2); line-height: 1.55; }
    .chk-sub { margin: 4px 0 0 22px; font-size: 12px; color: var(--muted); }
    .title-block { display: grid; grid-template-columns: 1.5fr 1fr 1fr 1fr; border-top: 1.5px solid var(--line-strong); background: var(--surface); font-family: var(--mono); }
    .tb-cell { padding: 8px 12px; border-right: 1px solid var(--line-strong); }
    .tb-cell:last-child { border-right: none; }
    .tb-k { display: block; font-size: 8.5px; color: var(--faint); letter-spacing: 0.08em; text-transform: uppercase; }
    .tb-v { font-size: 10.5px; font-weight: 700; color: var(--ink); }
    .ev-drawer { position: fixed; right: 20px; bottom: 20px; width: min(460px, calc(100vw - 32px)); background: var(--paper); border: 1.5px solid var(--ink); box-shadow: 0 14px 36px rgba(0,0,0,0.18); display: none; z-index: 90; }
    .ev-drawer.open { display: block; }
    .ev-drawer-head { padding: 8px 12px; background: var(--ink); color: var(--paper); display: flex; justify-content: space-between; align-items: center; font-family: var(--mono); font-size: 11px; font-weight: 700; }
    .ev-close { background: transparent; border: 1px solid rgba(255,255,255,0.45); color: #ffffff; font-family: var(--mono); font-size: 10px; padding: 2px 6px; cursor: pointer; }
    .ev-drawer-body { padding: 12px 14px; font-size: 12.5px; line-height: 1.55; max-height: 70vh; overflow-y: auto; }
    .ev-title { font-weight: 700; margin-bottom: 6px; color: var(--ink); }
    .ev-meta { font-family: var(--mono); font-size: 10px; color: var(--muted); margin-bottom: 8px; }
    .ev-quote { border-left: 2.5px solid var(--ink); background: var(--surface); padding: 8px 10px; font-size: 12px; color: var(--ink-2); margin-bottom: 8px; }
    .ev-deep-box { border: 1px solid var(--line-strong); background: var(--paper); padding: 8px 10px; margin-bottom: 8px; font-size: 11.8px; }
    .ev-deep-row { margin-bottom: 5px; }
    .ev-deep-row:last-child { margin-bottom: 0; }
    .ev-deep-k { font-family: var(--mono); font-size: 9.5px; font-weight: 700; letter-spacing: 0.04em; color: var(--ink); text-transform: uppercase; margin-right: 4px; }
    .ev-src { font-family: var(--mono); font-size: 10.5px; word-break: break-all; }
    @media (max-width: 900px) {
      .meta-grid { grid-template-columns: repeat(2, 1fr); }
      .meta-cell { border-bottom: 1px solid var(--line); }
      .body-grid { grid-template-columns: 1fr; }
      .toc-rail { border-right: none; border-bottom: 1px solid var(--line); }
      .content-pane { padding: 20px; }
      .ev-spec-row { grid-template-columns: 1fr; gap: 2px; }
      .title-block { grid-template-columns: 1fr 1fr; }
    }
    @media print {
      body { background: #ffffff; font-size: 10.5pt; }
      .topbar, .toc-rail, .ev-drawer, .filter-bar, .spec-tooltip { display: none !important; }
      .desk { padding: 0; }
      .sheet { border: none; box-shadow: none; max-width: 100%; }
      .body-grid { grid-template-columns: 1fr; }
      .content-pane { padding: 12px 0; }
      .doc-header { padding: 0 0 14px; }
      .is-hidden { display: block !important; }
      tr.is-hidden { display: table-row !important; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-left">
      <span class="doc-stamp">ZR-WF-001</span>
      <span class="doc-sub">${esc(state.run_id)} · ${esc(modeLabel)} · DSH-ZRESEARCH</span>
    </div>
    <div style="display:flex;align-items:center;flex-wrap:wrap;gap:4px;">
      <nav class="nav-group" aria-label="In-Document Section Jump">${navLinks.join("")}</nav>
      <button type="button" class="print-btn" onclick="window.print()">PRINT / PDF</button>
    </div>
  </header>
  <main class="desk">
    <article class="sheet">
      <div class="doc-header">
        <div class="eyebrow">DSH-ZRESEARCH UNIFIED DELIVERABLE · MONOCHROME TECHNICAL SPEC SHEET · REV 1.4</div>
        <h1 class="doc-title">${esc(headingTitle)}</h1>
        <div class="meta-grid">
          <div class="meta-cell"><span class="meta-k">WORKFLOW MODE</span><span class="meta-v">${esc(modeLabel)}</span></div>
          <div class="meta-cell"><span class="meta-k">TIME WINDOW / DEPTH</span><span class="meta-v">${esc(state.time_window || "不限")} · ${esc(depthTag)}</span></div>
          <div class="meta-cell"><span class="meta-k">WEIGHT PROFILE</span><span class="meta-v">${esc(String(state.weight_profile || "balanced").toUpperCase())}</span></div>
          <div class="meta-cell"><span class="meta-k">VERIFICATION (V1)</span><span class="meta-v">${esc(verifySummary)}</span></div>
        </div>
        ${buildWeightStripHtml(state, evidence)}
      </div>
      <div class="body-grid">
        <aside class="toc-rail"><div class="toc-sticky"><div class="toc-head">CONTENTS / INDEX</div><ul class="toc-list">${tocHtml}</ul></div></aside>
        <section class="content-pane" id="part-i-start">${bodyHtml}</section>
      </div>
      <footer class="title-block">
        <div class="tb-cell"><span class="tb-k">DOCUMENT / TOPIC</span><span class="tb-v">${esc(topicShort)}</span></div>
        <div class="tb-cell"><span class="tb-k">SPEC ENGINE</span><span class="tb-v">DSH-ZRESEARCH · REV 1.4</span></div>
        <div class="tb-cell"><span class="tb-k">GENERATED AT (UTC)</span><span class="tb-v">${esc(state.last_rendered_at || state.created_at || "")}</span></div>
        <div class="tb-cell"><span class="tb-k">MANIFEST SEAL</span><span class="tb-v">${esc(sealShort)}</span></div>
      </footer>
    </article>
  </main>
  <div class="spec-tooltip" id="specTooltip" role="tooltip" aria-hidden="true">
    <div class="spec-tip-head"><span id="tipStage"></span><span id="tipTier"></span></div>
    <div class="spec-tip-body"><div class="spec-tip-name" id="tipName"></div><div class="spec-tip-stats" id="tipStats"></div><div class="spec-tip-ch" id="tipChannels"></div></div>
  </div>
  <aside class="ev-drawer" id="evDrawer" aria-live="polite">
    <div class="ev-drawer-head"><span id="evHeadId">EVIDENCE INSPECTOR</span><button type="button" class="ev-close" id="evCloseBtn">CLOSE [ESC]</button></div>
    <div class="ev-drawer-body"><div class="ev-title" id="evTitle"></div><div class="ev-meta" id="evMeta"></div><div class="ev-quote" id="evQuote"></div><div class="ev-deep-box" id="evDeepBox" style="display:none;"></div><div class="ev-src" id="evSrc"></div></div>
  </aside>
  <script>
    (function () {
      var EVIDENCE = ${JSON.stringify(evMap).replace(/<\//g, "<\\/")};
      var STAGE_NAMES = ${JSON.stringify(stageNames).replace(/<\//g, "<\\/")};
      var drawer = document.getElementById('evDrawer');
      var headId = document.getElementById('evHeadId');
      var titleEl = document.getElementById('evTitle');
      var metaEl = document.getElementById('evMeta');
      var quoteEl = document.getElementById('evQuote');
      var deepBox = document.getElementById('evDeepBox');
      var srcEl = document.getElementById('evSrc');
      var closeBtn = document.getElementById('evCloseBtn');
      var activeBtn = null;
      var tip = document.getElementById('specTooltip');
      var tipStage = document.getElementById('tipStage');
      var tipTier = document.getElementById('tipTier');
      var tipName = document.getElementById('tipName');
      var tipStats = document.getElementById('tipStats');
      var tipChannels = document.getElementById('tipChannels');

      function showStageTip(el) {
        var st = el.getAttribute('data-tip-stage');
        if (!st) return;
        tipStage.textContent = st;
        tipTier.textContent = el.getAttribute('data-tip-meta') || el.getAttribute('data-tip-tier') || '';
        tipName.textContent = el.getAttribute('data-tip-name') || st;
        tipStats.textContent = el.getAttribute('data-tip-stats') || '';
        tipChannels.textContent = '覆盖信源：' + (el.getAttribute('data-tip-channels') || '');
        tip.classList.add('show');
        tip.setAttribute('aria-hidden', 'false');
        var r = el.getBoundingClientRect();
        var tw = tip.offsetWidth || 300;
        var th = tip.offsetHeight || 110;
        var left = r.left + r.width / 2 - tw / 2;
        if (left < 10) left = 10;
        if (left + tw > window.innerWidth - 10) left = window.innerWidth - tw - 10;
        var top = r.bottom + 8;
        if (top + th > window.innerHeight - 10 && r.top - th - 8 > 10) top = r.top - th - 8;
        tip.style.left = Math.round(left) + 'px';
        tip.style.top = Math.round(top) + 'px';
      }
      function hideStageTip() { tip.classList.remove('show'); tip.setAttribute('aria-hidden', 'true'); }
      document.querySelectorAll('.has-stage-tip').forEach(function (el) {
        el.addEventListener('mouseenter', function () { showStageTip(el); });
        el.addEventListener('mouseleave', hideStageTip);
        el.addEventListener('focus', function () { showStageTip(el); });
        el.addEventListener('blur', hideStageTip);
      });

      var curStage = 'ALL', curDepth = 'ALL';
      function applyFilters() {
        document.querySelectorAll('.ev-filterable').forEach(function (node) {
          var stOk = (curStage === 'ALL') || (node.getAttribute('data-stage') === curStage);
          var dpOk = (curDepth === 'ALL') || (node.getAttribute('data-depth') === curDepth);
          node.classList.toggle('is-hidden', !(stOk && dpOk));
        });
      }
      document.querySelectorAll('[data-flt-stage]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          curStage = btn.getAttribute('data-flt-stage');
          document.querySelectorAll('[data-flt-stage]').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          applyFilters();
        });
      });
      document.querySelectorAll('[data-flt-depth]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          curDepth = btn.getAttribute('data-flt-depth');
          document.querySelectorAll('[data-flt-depth]').forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          applyFilters();
        });
      });

      function addDeepRow(label, val) {
        if (!val) return;
        var row = document.createElement('div');
        row.className = 'ev-deep-row';
        var k = document.createElement('span');
        k.className = 'ev-deep-k';
        k.textContent = label + ':';
        var v = document.createElement('span');
        v.textContent = val;
        row.appendChild(k); row.appendChild(v);
        deepBox.appendChild(row);
      }
      function closeDrawer() {
        drawer.classList.remove('open');
        if (activeBtn) { activeBtn.classList.remove('active'); activeBtn = null; }
      }
      document.querySelectorAll('.cite-chip[data-cid]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var cid = btn.getAttribute('data-cid');
          var item = EVIDENCE[cid];
          if (!item) return;
          if (activeBtn) activeBtn.classList.remove('active');
          activeBtn = btn; btn.classList.add('active');
          var rdLabel = item.read_depth === 'deep' ? 'DEEP READ' : (item.degraded_reason ? 'DEGRADED' : 'SNIPPET');
          var stName = STAGE_NAMES[item.stage] || item.stage;
          var grdTag = item.quote_grounding && item.quote_grounding.status === 'VERIFIED' ? ' · GRD✓' : '';
          var rcsSub = item.rcs_breakdown ? (' (R' + item.rcs_breakdown.rel + '/A' + item.rcs_breakdown.auth + '/T' + item.rcs_breakdown.rec + ')') : '';
          headId.textContent = 'EVIDENCE · [' + cid + '] · RCS ' + item.rcs_score + '/10' + grdTag + ' · ' + rdLabel;
          titleEl.textContent = item.title || cid;
          metaEl.textContent = 'STAGE: ' + item.stage + ' (' + stName + ') · RCS: ' + item.rcs_score + rcsSub + ' · DATE: ' + (item.date || 'N/A') + ' · AUTH: ' + (item.authority || 'N/A') + (item.snapshot_sha256 ? ' · SHA256: ' + item.snapshot_sha256.slice(0, 12) : '');
          quoteEl.textContent = item.quote || '';
          deepBox.textContent = '';
          if (item.read_depth === 'deep') {
            addDeepRow('MECHANISM', item.method_details);
            addDeepRow('METRICS', item.key_metrics);
            addDeepRow('LIMITATIONS', item.limitations);
            deepBox.style.display = 'block';
          } else if (item.degraded_reason) {
            addDeepRow('DEGRADED', item.degraded_reason);
            deepBox.style.display = 'block';
          } else {
            deepBox.style.display = 'none';
          }
          srcEl.textContent = '';
          if (item.source && /^https?:\\/\\//.test(item.source)) {
            var a = document.createElement('a');
            a.className = 'ext-link'; a.href = item.source; a.target = '_blank'; a.rel = 'noopener noreferrer';
            a.textContent = item.source;
            srcEl.appendChild(a);
          } else {
            srcEl.textContent = 'SOURCE: ' + (item.source || 'N/A');
          }
          drawer.classList.add('open');
        });
      });
      closeBtn.addEventListener('click', closeDrawer);
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeDrawer(); hideStageTip(); } });
    })();
  </script>
</body>
</html>`;

  writeTextAtomic(htmlPath, htmlOut);
  return htmlPath;
}
