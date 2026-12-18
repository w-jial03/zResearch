#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Unified Monochrome Technical Spec-Sheet HTML Renderer (ZR-WF-001 v1.4)
Zero external dependencies; Python 3.6+ compatible.

Renders the single unified deliverable `outputs/report.html` combining:
  - Part I  : Domain Research Report (O1)
  - Part II : Project Evolution & Advisory (O2, present only in Mode M2)
  - Part III: Interactive Evidence Store & Human Verification Checklist (O3 Appendix)
"""

import html
import json
import os
import re

try:
    from urllib.parse import urlparse
except ImportError:
    urlparse = None

APPENDIX_MARKER = "<!-- ZR-APPENDIX-START -->"

STAGE_META = {
    "S1": {
        "short": "新闻与产业动态",
        "name": "新闻与产业动态 (News & Industry Signals)",
        "channels": "权威科技媒体、厂商官方发布、融资/并购动态、行业峰会新闻"
    },
    "S2": {
        "short": "学术论文与综述",
        "name": "学术论文与综述 (Academic Papers & Preprints)",
        "channels": "arXiv、IEEE Xplore、ACM DL、Nature/Science、Semantic Scholar"
    },
    "S3": {
        "short": "开源与工程项目",
        "name": "开源与工程项目 (OSS & Engineering Repos)",
        "channels": "GitHub、Hugging Face、ModelScope、Gitee、官方文档"
    },
    "S4": {
        "short": "技术标准与白皮书",
        "name": "技术标准与白皮书 (Standards & Technical Specs)",
        "channels": "ISO/IEC、国标平台、IETF/RFC、IEEE、SAE、行业白皮书"
    },
    "S5": {
        "short": "专利与知识产权",
        "name": "专利与知识产权 (Patents & IP Landscape)",
        "channels": "Google Patents、USPTO、EPO、CNIPA、专利检索分析报告"
    },
    "S6": {
        "short": "基准评测与数据集",
        "name": "基准评测与数据集 (Benchmarks & Datasets)",
        "channels": "PapersWithCode、Hugging Face Datasets、权威评测榜单与测试规范"
    },
    "S7": {
        "short": "产品竞品与规格书",
        "name": "产品竞品与规格书 (Products & Datasheets)",
        "channels": "竞品官方文档、芯片/硬件 Datasheet、API 规格与商业落地案例"
    },
    "S8": {
        "short": "政策法规与安全合规",
        "name": "政策法规与安全合规 (Policy, Regulation & Safety)",
        "channels": "监管机构法规、安全与数据合规标准、行业准入指南"
    },
    "S9": {
        "short": "专家社区与踩坑实录",
        "name": "专家社区与踩坑实录 (Expert Forums & Postmortems)",
        "channels": "一线工程师博客、GitHub Issues/Discussions、Hacker News、专业论坛"
    },
    "S*": {
        "short": "自定义扩展槽位",
        "name": "自定义扩展槽位 (Custom Track Slot)",
        "channels": "用户在 Brief 中指定的垂直站点、会议或内部知识库"
    }
}


def esc(text):
    return html.escape(str(text), quote=True)


def slugify(text, counter):
    base = re.sub(r"[^a-zA-Z0-9\u4e00-\u9fff]+", "-", text).strip("-").lower()
    if not base:
        base = "sec"
    idx = counter.get(base, 0) + 1
    counter[base] = idx
    return base if idx == 1 else "{}-{}".format(base, idx)


def format_source_display(source):
    src = str(source or "").strip()
    if not src:
        return "", ""
    if re.match(r"^https?://", src, re.I):
        label = src
        if urlparse is not None:
            try:
                parsed = urlparse(src)
                host = (parsed.netloc or "").replace("www.", "")
                path = (parsed.path or "").rstrip("/")
                if host:
                    if path and len(path) <= 34:
                        label = host + path
                    elif path:
                        parts = [p for p in path.split("/") if p]
                        tail = "/".join(parts[:2])
                        if len(tail) > 30:
                            tail = tail[:27] + "…"
                        label = host + "/" + tail + ("/…" if len(parts) > 2 else "")
                    else:
                        label = host
            except Exception:
                pass
        if len(label) > 52:
            label = label[:49] + "…"
        return src, label
    return "", src


def _tier_badge(tok):
    cls_map = {
        "VERIFIED_FACT": "badge badge-solid",
        "INFERRED_HYPOTHESIS": "badge badge-outline",
        "LAB_CHECK_REQUIRED": "badge badge-dashed",
        "CORE": "badge badge-solid",
        "SUPPORT": "badge badge-outline",
        "SCAN": "badge badge-dashed",
        "DEEP": "badge badge-solid",
        "SNIPPET": "badge badge-outline",
        "DEGRADED": "badge badge-dashed"
    }
    return '<span class="{}">{}</span>'.format(cls_map.get(tok, "badge"), esc(tok))


def _cite_chip_html(cid, valid_ext_ids):
    if cid in valid_ext_ids:
        return '<button type="button" class="cite-chip" data-cid="{0}" title="点击查看证据 {0}">[{0}]</button>'.format(esc(cid))
    return '<span class="cite-chip cite-missing">[{0}]</span>'.format(esc(cid))


PART2_HEADING_BODY_RE = re.compile(
    r"Part\s*(?:II|2)\b|项目演进|项目调整建议|项目改造建议|本地项目对标|本地项目诊断|Project\s+Advisory",
    re.I
)
_MULTI_CITE_EXACT_RE = re.compile(
    r"^\[((?:S\d+-\d+|S\*-\d+|XD-\d+)(?:\s*[,;、]\s*(?:S\d+-\d+|S\*-\d+|XD-\d+))*)\]$"
)
_MULTI_CITE_GLOBAL_RE = re.compile(
    r"\[((?:S\d+-\d+|S\*-\d+|XD-\d+)(?:\s*[,;、]\s*(?:S\d+-\d+|S\*-\d+|XD-\d+))*)\]"
)


def _strip_md_inline(text):
    s = str(text or "")
    s = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", r"\1", s)
    s = re.sub(r"`([^`]+)`", r"\1", s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"\1", s)
    s = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"\1", s)
    return s.strip()


def _render_cite_group(inner, valid_ext_ids):
    return " ".join(
        _cite_chip_html(cid, valid_ext_ids)
        for cid in re.split(r"\s*[,;、]\s*", inner)
        if cid
    )


def _style_semantic_token(raw, valid_ext_ids, in_code=True):
    stripped = raw.strip()
    m_cite = _MULTI_CITE_EXACT_RE.match(stripped)
    if m_cite:
        return _render_cite_group(m_cite.group(1), valid_ext_ids)

    m_loc = re.match(r"^\[LOCAL:([^\]\s]+)\]$", stripped)
    if m_loc:
        return '<span class="local-chip">LOCAL · {}</span>'.format(esc(m_loc.group(1)))

    if stripped in ("VERIFIED_FACT", "INFERRED_HYPOTHESIS", "LAB_CHECK_REQUIRED", "CORE", "SUPPORT", "SCAN", "DEEP", "SNIPPET", "DEGRADED"):
        return _tier_badge(stripped)

    if stripped in ("P0", "P1", "P2", "CONFIRMED", "REVISED", "REFUTED"):
        cls = "badge badge-solid" if stripped in ("P0", "CONFIRMED") else ("badge badge-outline" if stripped in ("P1", "REVISED") else "badge badge-dashed")
        return '<span class="{}">{}</span>'.format(cls, esc(stripped))

    if stripped in ("GAP", "CONFLICT", "OPPORTUNITY", "RISK", "CONTRADICTION", "FALSIFICATION", "BLIND_SPOT", "M2_MIGRATION"):
        return '<span class="badge badge-dim">{}</span>'.format(esc(stripped))

    if re.match(r"^\[(L-\d+|X-\d+|C-\d+)\]$", stripped):
        return '<span class="badge badge-outline">{}</span>'.format(esc(stripped))

    if in_code:
        return "<code>{}</code>".format(esc(raw))
    return esc(raw)


def render_inline(text, valid_ext_ids):
    """Render inline Markdown safely without ever double-matching restored HTML tokens."""
    code_tokens = []
    html_tokens = []

    def _hold_code(m):
        code_tokens.append(m.group(1))
        return "\x00CODE{}\x00".format(len(code_tokens) - 1)

    def _hold_html(snippet):
        html_tokens.append(snippet)
        return "\x00HTML{}\x00".format(len(html_tokens) - 1)

    # 1. Hold inline code first so regexes never touch backtick contents
    text = re.sub(r"`([^`]+)`", _hold_code, str(text))
    s = esc(text)

    # 2. Hold explicit Markdown links [label](url)
    def _md_link(m):
        return _hold_html('<a class="ext-link" href="{}" target="_blank" rel="noopener noreferrer">{}</a>'.format(
            m.group(2), m.group(1)
        ))

    s = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", _md_link, s)

    # 3. Hold bare https?:// URLs (trimming trailing punctuation)
    def _bare_url(m):
        raw_u = m.group(1)
        trail = ""
        while raw_u and raw_u[-1] in ".,;:)":
            trail = raw_u[-1] + trail
            raw_u = raw_u[:-1]
        if not raw_u:
            return m.group(1)
        return _hold_html('<a class="ext-link" href="{0}" target="_blank" rel="noopener noreferrer">{0}</a>'.format(raw_u)) + trail

    s = re.sub(r"(https?://[^\s<>()]+)", _bare_url, s)

    # 4. Emphasis
    s = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", s)

    # 5. Convert bare citations (single & multi-ID) / local anchors / certainty tags BEFORE restoring code tokens
    #    (prevents double-wrapping `[S1-001]` into nested <button><button>!)
    s = _MULTI_CITE_GLOBAL_RE.sub(
        lambda m: _hold_html(_render_cite_group(m.group(1), valid_ext_ids)),
        s
    )
    s = re.sub(
        r"\[LOCAL:([^\]\s]+)\]",
        lambda m: _hold_html('<span class="local-chip">LOCAL · {}</span>'.format(m.group(1))),
        s
    )
    s = re.sub(
        r"\b(VERIFIED_FACT|INFERRED_HYPOTHESIS|LAB_CHECK_REQUIRED)\b",
        lambda m: _hold_html(_tier_badge(m.group(1))),
        s
    )

    # 6. Restore code tokens (styled semantically) and held HTML tokens
    s = re.sub(
        r"\x00CODE(\d+)\x00",
        lambda m: _style_semantic_token(code_tokens[int(m.group(1))], valid_ext_ids, in_code=True),
        s
    )
    s = re.sub(r"\x00HTML(\d+)\x00", lambda m: html_tokens[int(m.group(1))], s)
    return s


def _split_table_row(line):
    inner = line.strip()
    if inner.startswith("|"):
        inner = inner[1:]
    if inner.endswith("|") and not inner.endswith("\\|"):
        inner = inner[:-1]
    cells = []
    cur = []
    in_code = False
    i = 0
    n = len(inner)
    while i < n:
        ch = inner[i]
        if ch == "\\" and i + 1 < n and inner[i + 1] == "|":
            cur.append("|")
            i += 2
            continue
        if ch == "`":
            in_code = not in_code
            cur.append(ch)
            i += 1
            continue
        if ch == "|" and not in_code:
            cells.append("".join(cur).strip())
            cur = []
            i += 1
            continue
        cur.append(ch)
        i += 1
    cells.append("".join(cur).strip())
    return cells


def markdown_to_html(md_text, valid_ext_ids):
    cleaned = re.sub(r"<!--.*?-->", "", md_text, flags=re.S)
    lines = cleaned.splitlines()
    out = []
    toc = []
    part_anchors = {}
    slug_counter = {}
    i = 0
    n = len(lines)
    doc_title = ""

    while i < n:
        line = lines[i]
        stripped = line.strip()
        if not stripped:
            i += 1
            continue

        if stripped.startswith("```"):
            lang = stripped[3:].strip()
            code_lines = []
            i += 1
            while i < n and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            i += 1
            lang_attr = ' data-lang="{}"'.format(esc(lang)) if lang else ""
            out.append('<pre class="code-block"{}><code>{}</code></pre>'.format(
                lang_attr, esc("\n".join(code_lines))
            ))
            continue

        if re.match(r"^[-*_]{3,}$", stripped):
            out.append('<hr class="rule" />')
            i += 1
            continue

        hm = re.match(r"^(#{1,6})\s+(.+?)\s*$", stripped)
        if hm:
            lvl = len(hm.group(1))
            raw_title = hm.group(2)
            plain_title = _strip_md_inline(raw_title) or raw_title
            if lvl == 1 and not doc_title:
                doc_title = plain_title
                i += 1
                continue
            eff_lvl = 2 if lvl == 1 else lvl
            sid = slugify(plain_title, slug_counter)
            if eff_lvl == 2:
                if re.search(r"Part\s*(I|1)\b|领域调研", plain_title, re.I) and "part1" not in part_anchors:
                    part_anchors["part1"] = sid
                elif PART2_HEADING_BODY_RE.search(plain_title) and "part2" not in part_anchors:
                    part_anchors["part2"] = sid
                elif re.search(r"Part\s*(III|3)\b|附录|证据原文库", plain_title, re.I) and "part3" not in part_anchors:
                    part_anchors["part3"] = sid
            if eff_lvl in (2, 3):
                is_part = bool(eff_lvl == 2 and re.search(r"^Part\s+(I|II|III|1|2|3)\b", plain_title, re.I))
                toc.append({"level": eff_lvl, "id": sid, "title": plain_title, "is_part": is_part})
            cls_attr = ' class="part-heading"' if (eff_lvl == 2 and re.search(r"^Part\s+(I|II|III|1|2|3)\b", plain_title, re.I)) else ""
            out.append('<h{0} id="{1}"{2}>{3}</h{0}>'.format(
                eff_lvl, sid, cls_attr, render_inline(raw_title, valid_ext_ids)
            ))
            i += 1
            continue

        if stripped.startswith(">"):
            bq_lines = []
            while i < n and lines[i].strip().startswith(">"):
                bq_lines.append(re.sub(r"^>\s?", "", lines[i].strip()))
                i += 1
            bq_html = "<br />".join(render_inline(x, valid_ext_ids) for x in bq_lines)
            out.append('<blockquote class="callout">{}</blockquote>'.format(bq_html))
            continue

        if "|" in stripped and i + 1 < n and re.match(r"^\|?[\s:-]+\|[\s|:-]+$", lines[i + 1].strip()):
            headers = _split_table_row(stripped)
            i += 2
            rows = []
            while i < n and "|" in lines[i].strip() and lines[i].strip():
                rows.append(_split_table_row(lines[i]))
                i += 1
            tbl = ['<div class="table-wrap"><table class="spec-table"><thead><tr>']
            for h in headers:
                tbl.append("<th>{}</th>".format(render_inline(h, valid_ext_ids)))
            tbl.append("</tr></thead><tbody>")
            for row in rows:
                tbl.append("<tr>")
                for col_idx in range(len(headers)):
                    cell = row[col_idx] if col_idx < len(row) else ""
                    tbl.append("<td>{}</td>".format(render_inline(cell, valid_ext_ids)))
                tbl.append("</tr>")
            tbl.append("</tbody></table></div>")
            out.append("".join(tbl))
            continue

        if re.match(r"^[-*]\s+", stripped):
            items = []
            while i < n:
                cur = lines[i]
                if not cur.strip():
                    break
                lm = re.match(r"^(\s*)[-*]\s+(.*)$", cur)
                if not lm:
                    break
                indent = len(lm.group(1))
                content = lm.group(2)
                cb = re.match(r"^\[([ xX])\]\s+(.*)$", content)
                cls = ' class="sub-item"' if indent >= 2 else ""
                if cb:
                    checked = cb.group(1).lower() == "x"
                    box = '<span class="chk {}">{}</span>'.format("checked" if checked else "", "✓" if checked else "")
                    items.append("<li{}>{} {}</li>".format(cls, box, render_inline(cb.group(2), valid_ext_ids)))
                else:
                    items.append("<li{}>{}</li>".format(cls, render_inline(content, valid_ext_ids)))
                i += 1
            out.append('<ul class="spec-list">{}</ul>'.format("".join(items)))
            continue

        if re.match(r"^\d+\.\s+", stripped):
            items = []
            while i < n:
                cur_s = lines[i].strip()
                om = re.match(r"^\d+\.\s+(.*)$", cur_s)
                if not om:
                    break
                items.append("<li>{}</li>".format(render_inline(om.group(1), valid_ext_ids)))
                i += 1
            out.append('<ol class="spec-olist">{}</ol>'.format("".join(items)))
            continue

        para_lines = [stripped]
        i += 1
        while i < n:
            nxt = lines[i].strip()
            if not nxt or nxt.startswith("#") or nxt.startswith(">") or nxt.startswith("```") or re.match(r"^[-*]\s+", nxt) or re.match(r"^\d+\.\s+", nxt) or re.match(r"^[-*_]{3,}$", nxt):
                break
            if "|" in nxt and i + 1 < n and re.match(r"^\|?[\s:-]+\|[\s|:-]+$", lines[i + 1].strip()):
                break
            para_lines.append(nxt)
            i += 1
        out.append("<p>{}</p>".format(render_inline(" ".join(para_lines), valid_ext_ids)))

    return doc_title, "\n".join(out), toc, part_anchors


def _stage_tip_attrs(st, wi, stage_counts, stage_deep_counts):
    meta = STAGE_META.get(st, {"short": st, "name": st, "channels": "自定义检索信源"})
    tier = wi.get("tier", "SUPPORT")
    weight = wi.get("weight", 2)
    share = wi.get("share", 0.0)
    quota = wi.get("quota", 0)
    dquota = wi.get("deep_quota", 0)
    cnt = stage_counts.get(st, 0)
    dcnt = stage_deep_counts.get(st, 0)
    stats = "实采 {}/{} 条 · 深读 {}/{} 条".format(cnt, quota, dcnt, dquota) if quota else "实采 {} 条 · 深读 {} 条".format(cnt, dcnt)
    fallback_title = "{} · {} | {} (w={}, {:.0%}) | {} | {}".format(
        st, meta["name"], tier, weight, share, stats, meta["channels"]
    )
    return (
        ' data-tip-stage="{st}"'
        ' data-tip-name="{name}"'
        ' data-tip-tier="{tier}"'
        ' data-tip-meta="{tier} · w={w} · 注意力占比 {share:.0%}"'
        ' data-tip-stats="{stats}"'
        ' data-tip-channels="{channels}"'
        ' title="{title}"'
        ' tabindex="0"'
    ).format(
        st=esc(st),
        name=esc(meta["name"]),
        tier=esc(tier),
        w=esc(weight),
        share=share,
        stats=esc(stats),
        channels=esc(meta["channels"]),
        title=esc(fallback_title)
    )


def build_weight_strip_html(state, evidence=None):
    sw = state.get("stage_weights", {})
    stages = state.get("active_stages", [])
    if not stages:
        return ""
    stage_counts = {}
    stage_deep_counts = {}
    for e in (evidence or []):
        st_e = e.get("stage", "")
        stage_counts[st_e] = stage_counts.get(st_e, 0) + 1
        if e.get("read_depth") == "deep":
            stage_deep_counts[st_e] = stage_deep_counts.get(st_e, 0) + 1

    segs = []
    legend = []
    for st in stages:
        wi = sw.get(st, {"weight": 2, "tier": "SUPPORT", "share": round(1.0 / len(stages), 4)})
        tier = wi.get("tier", "SUPPORT")
        cls = "w-seg w-core" if tier == "CORE" else ("w-seg w-support" if tier == "SUPPORT" else "w-seg w-scan")
        tip_attrs = _stage_tip_attrs(st, wi, stage_counts, stage_deep_counts)
        segs.append('<div class="has-stage-tip {cls}" style="flex:{w};"{attrs}>{st} {share:.0%}</div>'.format(
            cls=cls, w=wi.get("weight", 1), attrs=tip_attrs, st=esc(st), share=wi.get("share", 0)
        ))
        pill_cls = "pill-core" if tier == "CORE" else ("pill-support" if tier == "SUPPORT" else "pill-scan")
        legend.append('<span class="w-pill has-stage-tip {cls}"{attrs}>{st} · {tier}</span>'.format(
            cls=pill_cls, attrs=tip_attrs, st=esc(st), tier=esc(tier)
        ))
    return (
        '<div class="weight-strip">'
        '<div class="weight-head">'
        '<span>ATTENTION WEIGHT ALLOCATION · PROFILE: {}</span>'
        '<span>悬停阶段查看说明 · CORE (SOLID) · SUPPORT (GRAY) · SCAN (HATCHED)</span>'
        '</div>'
        '<div class="weight-bar">{}</div>'
        '<div class="weight-legend">{}</div>'
        '</div>'
    ).format(esc(state.get("weight_profile", "balanced").upper()), "".join(segs), "".join(legend))


def build_part3_html(state, evidence, cross, valid_ext_ids, xdom_cards=None):
    """Render Part III as purpose-built monochrome spec tables, interactive evidence & XDOM cards & checklist."""
    sw = state.get("stage_weights", {})
    stages = state.get("active_stages", [])
    ev_list = list(evidence or [])
    cross_list = list(cross or [])
    xd_list = list(xdom_cards or [])

    stage_counts = {}
    stage_deep_counts = {}
    depth_counts = {"deep": len(xd_list), "degraded": 0, "snippet": 0}
    for e in ev_list:
        st_e = e.get("stage", "")
        stage_counts[st_e] = stage_counts.get(st_e, 0) + 1
        if e.get("read_depth") == "deep":
            stage_deep_counts[st_e] = stage_deep_counts.get(st_e, 0) + 1
            depth_counts["deep"] += 1
        elif e.get("degraded_reason"):
            depth_counts["degraded"] += 1
        else:
            depth_counts["snippet"] += 1

    # Stage & depth interactive filter bar
    st_btns = ['<button type="button" class="flt-btn active" data-flt-stage="ALL">ALL ({})</button>'.format(len(ev_list) + len(xd_list))]
    for st in stages:
        meta = STAGE_META.get(st, {"short": st, "name": st, "channels": ""})
        wi = sw.get(st, {"weight": 2, "tier": "SUPPORT", "share": 0})
        tip_attrs = _stage_tip_attrs(st, wi, stage_counts, stage_deep_counts)
        st_btns.append('<button type="button" class="flt-btn has-stage-tip" data-flt-stage="{st}"{attrs}>{st} {short} ({cnt})</button>'.format(
            st=esc(st), attrs=tip_attrs, short=esc(meta["short"]), cnt=stage_counts.get(st, 0)
        ))
    if xd_list:
        st_btns.append('<button type="button" class="flt-btn" data-flt-stage="XDOM" title="跨领域同构启发卡片 (INFERRED_HYPOTHESIS)">XDOM 跨领域 ({})</button>'.format(len(xd_list)))

    dp_btns = [
        '<button type="button" class="flt-btn active" data-flt-depth="ALL">全部纵深</button>',
        '<button type="button" class="flt-btn" data-flt-depth="deep">DEEP ({})</button>'.format(depth_counts["deep"]),
    ]
    if depth_counts["degraded"] > 0:
        dp_btns.append('<button type="button" class="flt-btn" data-flt-depth="degraded">DEGRADED ({})</button>'.format(depth_counts["degraded"]))
    if depth_counts["snippet"] > 0:
        dp_btns.append('<button type="button" class="flt-btn" data-flt-depth="snippet">SNIPPET ({})</button>'.format(depth_counts["snippet"]))

    parts = [
        '<hr class="rule" />',
        '<h2 id="part-iii-appendix" class="part-heading">Part III · 证据原文库与待人工核验清单（系统自动生成）</h2>',
        '<div class="filter-bar" id="evFilterBar">',
        '  <div class="flt-row"><span class="flt-label">STAGE</span><div class="flt-group">{}</div></div>'.format("".join(st_btns)),
        '  <div class="flt-row"><span class="flt-label">DEPTH</span><div class="flt-group">{}</div></div>'.format("".join(dp_btns)),
        '</div>',
        '<h3 id="part-iii-index">A. 检索源权重与证据索引（D1）</h3>',
        '<div class="table-wrap"><table class="spec-table ev-index-table">',
        '<thead><tr>',
        '  <th class="col-nowrap">ID</th>',
        '  <th class="col-nowrap">阶段 / 级别</th>',
        '  <th class="col-nowrap">纵深</th>',
        '  <th>标题与来源</th>',
        '  <th class="col-nowrap col-num">RCS</th>',
        '  <th class="col-nowrap">日期</th>',
        '</tr></thead><tbody>'
    ]

    for st in stages:
        wi = sw.get(st, {"weight": 2, "tier": "SUPPORT", "share": 0})
        tier = wi.get("tier", "SUPPORT")
        meta = STAGE_META.get(st, {"short": st, "name": st, "channels": ""})
        tip_attrs = _stage_tip_attrs(st, wi, stage_counts, stage_deep_counts)
        st_items = [e for e in ev_list if e.get("stage") == st]
        if not st_items:
            gap = state.get("stage_gaps", {}).get(st, "无记录")
            parts.append(
                '<tr class="ev-filterable" data-stage="{st}" data-depth="gap">'
                '<td class="col-nowrap">-</td>'
                '<td class="col-nowrap"><span class="st-tag has-stage-tip"{attrs}>{st}</span> {tbadge}</td>'
                '<td class="col-nowrap">-</td>'
                '<td class="ev-gap-cell"><em>阶段缺口：{gap}</em></td>'
                '<td class="col-nowrap col-num">-</td>'
                '<td class="col-nowrap">-</td>'
                '</tr>'.format(
                    st=esc(st), attrs=tip_attrs, tbadge=_tier_badge(tier), gap=esc(gap)
                )
            )
            continue

        for e in st_items:
            dp_key = "deep" if e.get("read_depth") == "deep" else ("degraded" if e.get("degraded_reason") else "snippet")
            rd_tok = dp_key.upper()
            href, label = format_source_display(e.get("source", ""))
            auth = str(e.get("authority") or "").strip()
            if href:
                src_html = '<a class="ext-link" href="{}" target="_blank" rel="noopener noreferrer">{}</a>'.format(esc(href), esc(label))
            else:
                src_html = '<span>{}</span>'.format(esc(label or "-"))
            auth_html = ' <span class="ev-auth">· {}</span>'.format(esc(auth)) if auth else ""
            parts.append(
                '<tr class="ev-filterable" data-stage="{st}" data-depth="{dp}">'
                '<td class="col-nowrap">{chip}</td>'
                '<td class="col-nowrap"><span class="st-tag has-stage-tip"{attrs}>{st}</span> {tbadge}</td>'
                '<td class="col-nowrap">{dbadge}</td>'
                '<td><div class="ev-tbl-title">{title}</div><div class="ev-tbl-sub">{src}{auth}</div></td>'
                '<td class="col-nowrap col-num mono-val">{rcs}/10</td>'
                '<td class="col-nowrap mono-val">{dt}</td>'
                '</tr>'.format(
                    st=esc(st),
                    dp=esc(dp_key),
                    chip=_cite_chip_html(e["id"], valid_ext_ids),
                    attrs=tip_attrs,
                    tbadge=_tier_badge(tier),
                    dbadge=_tier_badge(rd_tok),
                    title=esc(e.get("title", "")),
                    src=src_html,
                    auth=auth_html,
                    rcs=esc(e.get("rcs_score", "")),
                    dt=esc(e.get("date") or "-")
                )
            )

    for xd in xd_list:
        href, label = format_source_display(xd.get("source", ""))
        auth = str(xd.get("authority") or xd.get("source_domain") or "").strip()
        src_html = '<a class="ext-link" href="{}" target="_blank" rel="noopener noreferrer">{}</a>'.format(esc(href), esc(label)) if href else '<span>{}</span>'.format(esc(label or "-"))
        auth_html = ' <span class="ev-auth">· {}</span>'.format(esc(auth)) if auth else ""
        parts.append(
            '<tr class="ev-filterable" data-stage="XDOM" data-depth="deep">'
            '<td class="col-nowrap">{chip}</td>'
            '<td class="col-nowrap"><span class="st-tag">XDOM</span> {tbadge}</td>'
            '<td class="col-nowrap">{dbadge}</td>'
            '<td><div class="ev-tbl-title">[跨领域 · {dom}] {title}</div><div class="ev-tbl-sub">{src}{auth}</div></td>'
            '<td class="col-nowrap col-num mono-val">{rcs}/10</td>'
            '<td class="col-nowrap mono-val">{dt}</td>'
            '</tr>'.format(
                chip=_cite_chip_html(xd["id"], valid_ext_ids),
                tbadge=_tier_badge("INFERRED_HYPOTHESIS"),
                dbadge=_tier_badge("DEEP"),
                dom=esc(xd.get("source_domain", "")),
                title=esc(xd.get("mechanism_title", "")),
                src=src_html,
                auth=auth_html,
                rcs=esc(xd.get("rcs_score", 8.0)),
                dt=esc(xd.get("date") or "-")
            )
        )
    parts.append('</tbody></table></div>')

    # Section B: Monochrome Evidence Cards
    parts.append('<h3 id="part-iii-cards">B. 关键原文逐字摘录与深读卡片（Quotes &amp; Deep-Read Cards）</h3>')
    parts.append('<div class="ev-cards">')
    for e in ev_list:
        st = e.get("stage", "")
        wi = sw.get(st, {"weight": 2, "tier": "SUPPORT", "share": 0})
        meta = STAGE_META.get(st, {"short": st, "name": st, "channels": ""})
        tip_attrs = _stage_tip_attrs(st, wi, stage_counts, stage_deep_counts)
        dp_key = "deep" if e.get("read_depth") == "deep" else ("degraded" if e.get("degraded_reason") else "snippet")
        rd_tok = dp_key.upper()
        href, label = format_source_display(e.get("source", ""))
        if href:
            src_link = '<a class="ext-link ev-card-link" href="{}" target="_blank" rel="noopener noreferrer">{}</a>'.format(esc(href), esc(label))
        else:
            src_link = '<span class="ev-card-link">{}</span>'.format(esc(label or "-"))

        spec_rows = []
        if e.get("read_depth") == "deep":
            if e.get("method_details"):
                spec_rows.append(("核心机制 / 条款", e["method_details"]))
            if e.get("key_metrics"):
                spec_rows.append(("定量指标 / 参数", e["key_metrics"]))
            if e.get("limitations"):
                spec_rows.append(("局限与边界", e["limitations"]))
        elif e.get("degraded_reason"):
            spec_rows.append(("深读降级说明", e["degraded_reason"]))
        elif e.get("summary"):
            spec_rows.append(("要点摘要", e["summary"]))

        spec_html = ""
        if spec_rows:
            rows_buf = ['<div class="ev-card-specs">']
            for k, v in spec_rows:
                rows_buf.append(
                    '<div class="ev-spec-row">'
                    '<div class="ev-spec-k">{}</div>'
                    '<div class="ev-spec-v">{}</div>'
                    '</div>'.format(esc(k), render_inline(v, valid_ext_ids))
                )
            rows_buf.append('</div>')
            spec_html = "".join(rows_buf)

        parts.append(
            '<article class="ev-card ev-filterable" id="card-{id_attr}" data-stage="{st}" data-depth="{dp}">'
            '  <div class="ev-card-head">'
            '    <div class="ev-card-badges">'
            '      {chip} {dbadge} <span class="st-tag has-stage-tip"{attrs}>{st} · {short}</span>'
            '      <span class="ev-card-meta">RCS {rcs}/10 · {dt}</span>'
            '    </div>'
            '    {src_link}'
            '  </div>'
            '  <div class="ev-card-title">{title}</div>'
            '  <blockquote class="ev-card-quote">{quote}</blockquote>'
            '  {spec_html}'
            '</article>'.format(
                id_attr=esc(e["id"]),
                st=esc(st),
                dp=esc(dp_key),
                chip=_cite_chip_html(e["id"], valid_ext_ids),
                dbadge=_tier_badge(rd_tok),
                attrs=tip_attrs,
                short=esc(meta["short"]),
                rcs=esc(e.get("rcs_score", "")),
                dt=esc(e.get("date") or "-"),
                src_link=src_link,
                title=esc(e.get("title", "")),
                quote=esc(e.get("quote", "")),
                spec_html=spec_html
            )
        )
    for xd in xd_list:
        href, label = format_source_display(xd.get("source", ""))
        src_link = '<a class="ext-link ev-card-link" href="{}" target="_blank" rel="noopener noreferrer">{}</a>'.format(esc(href), esc(label)) if href else '<span class="ev-card-link">{}</span>'.format(esc(label or "-"))
        p_ids_txt = " ".join("[{}]".format(x) for x in xd.get("primary_ev_ids", []))
        xd_rows = [
            ("对应本领域瓶颈", "{}{}".format(xd.get("target_bottleneck", ""), (" " + p_ids_txt) if p_ids_txt else "")),
            ("结构同构映射", xd.get("isomorphic_mapping", "")),
            ("迁移假设", xd.get("transfer_hypothesis", "")),
            ("失效边界", xd.get("mismatch_bounds", ""))
        ]
        xd_rows = [(k, v) for k, v in xd_rows if str(v or "").strip()]
        spec_html = ""
        if xd_rows:
            spec_html = '<div class="ev-card-specs">' + "".join(
                '<div class="ev-spec-row"><div class="ev-spec-k">{}</div><div class="ev-spec-v">{}</div></div>'.format(
                    esc(k), render_inline(v, valid_ext_ids)
                ) for k, v in xd_rows
            ) + '</div>'
        parts.append(
            '<article class="ev-card ev-filterable" id="card-{id_attr}" data-stage="XDOM" data-depth="deep">'
            '  <div class="ev-card-head">'
            '    <div class="ev-card-badges">'
            '      {chip} {tbadge} <span class="st-tag">XDOM · {dom}</span>'
            '      <span class="ev-card-meta">RCS {rcs}/10 · {dt}</span>'
            '    </div>'
            '    {src_link}'
            '  </div>'
            '  <div class="ev-card-title">[跨领域 · {dom}] {title}</div>'
            '  <blockquote class="ev-card-quote">{quote}</blockquote>'
            '  {spec_html}'
            '</article>'.format(
                id_attr=esc(xd["id"]),
                chip=_cite_chip_html(xd["id"], valid_ext_ids),
                tbadge=_tier_badge("INFERRED_HYPOTHESIS"),
                dom=esc(xd.get("source_domain", "")),
                rcs=esc(xd.get("rcs_score", 8.0)),
                dt=esc(xd.get("date") or "-"),
                src_link=src_link,
                title=esc(xd.get("mechanism_title", "")),
                quote=esc(xd.get("quote", "")),
                spec_html=spec_html
            )
        )
    parts.append('</div>')

    # Section C: Human Verification Checklist
    parts.append('<h3 id="part-iii-checklist">C. 待人工核验清单（Verification Gap Checklist）</h3>')
    chk_items = []
    for st, reason in sorted((state.get("stage_gaps") or {}).items()):
        chk_items.append('<li><span class="chk"></span> <strong>阶段缺口 <code>{}</code></strong>：{}</li>'.format(
            esc(st), render_inline(reason, valid_ext_ids)
        ))
    for xd in xd_list:
        chk_items.append('<li><span class="chk"></span> <strong>跨领域启发验证 {chip}</strong> {tbadge}（{dom}）：验证「{hyp}」在失效边界「{bnd}」下的可行性</li>'.format(
            chip=_cite_chip_html(xd["id"], valid_ext_ids),
            tbadge=_tier_badge("INFERRED_HYPOTHESIS"),
            dom=esc(xd.get("source_domain", "")),
            hyp=render_inline(xd.get("transfer_hypothesis", ""), valid_ext_ids),
            bnd=render_inline(xd.get("mismatch_bounds", ""), valid_ext_ids)
        ))
    for e in ev_list:
        if e.get("degraded_reason"):
            chk_items.append('<li><span class="chk"></span> <strong>深读降级 {chip}</strong>（{title}）：{reason}（建议人工补充查阅全文）</li>'.format(
                chip=_cite_chip_html(e["id"], valid_ext_ids),
                title=esc(e.get("title", "")),
                reason=render_inline(e["degraded_reason"], valid_ext_ids)
            ))
    if state.get("mode") == "M2":
        for c in cross_list:
            if c.get("tier") in ("INFERRED_HYPOTHESIS", "LAB_CHECK_REQUIRED"):
                ext_chips = " ".join(_cite_chip_html(x, valid_ext_ids) for x in c.get("ext_ids", []))
                loc_chips = " ".join('<span class="local-chip">LOCAL · {}</span>'.format(esc(x)) for x in c.get("local_refs", []))
                vstep = '<div class="chk-sub">建议验证动作：{}</div>'.format(render_inline(c["verify_step"], valid_ext_ids)) if c.get("verify_step") else ""
                chk_items.append(
                    '<li><span class="chk"></span> <span class="badge badge-outline">[{cid}]</span> {tbadge} {pbadge}：{finding}'
                    '<div class="chk-sub">锚点：{ext} ↔ {loc}</div>{vstep}</li>'.format(
                        cid=esc(c.get("id", "")),
                        tbadge=_tier_badge(c.get("tier", "")),
                        pbadge=_style_semantic_token(c.get("priority", ""), valid_ext_ids, in_code=False),
                        finding=render_inline(c.get("finding", ""), valid_ext_ids),
                        ext=ext_chips,
                        loc=loc_chips,
                        vstep=vstep
                    )
                )
    chk_items.append('<li><span class="chk"></span> 抽查正文中高权重核心源（<span class="badge badge-solid">CORE</span>）的关键指标与上方原文摘录是否一致。</li>')
    if state.get("mode") == "M2":
        chk_items.append('<li><span class="chk"></span> 核对 Part II 中 <span class="badge badge-solid">P0</span> 优先改造项与团队实际算力/排期约束。</li>')

    parts.append('<div class="checklist-box"><ul class="chk-list">{}</ul></div>'.format("".join(chk_items)))

    toc_add = [
        {"level": 2, "id": "part-iii-appendix", "title": "Part III · 证据原文库与待人工核验清单", "is_part": True},
        {"level": 3, "id": "part-iii-index", "title": "A. 检索源权重与证据索引（D1）", "is_part": False},
        {"level": 3, "id": "part-iii-cards", "title": "B. 关键原文逐字摘录与深读卡片", "is_part": False},
        {"level": 3, "id": "part-iii-checklist", "title": "C. 待人工核验清单", "is_part": False}
    ]
    return "\n".join(parts), toc_add, "part-iii-appendix"


HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{page_title}</title>
  <style>
    :root {{
      --desk: #ebebeb;
      --paper: #ffffff;
      --surface: #f7f7f7;
      --surface-alt: #eeeeee;
      --ink: #0d0d0d;
      --ink-2: #2b2b2b;
      --muted: #5a5a5a;
      --faint: #8a8a8a;
      --line: #d8d8d8;
      --line-strong: #0d0d0d;
      --sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Helvetica Neue", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif;
      --mono: "SF Mono", "JetBrains Mono", "Fira Code", ui-monospace, Menlo, Consolas, monospace;
    }}

    * {{ box-sizing: border-box; margin: 0; padding: 0; }}
    html {{ scroll-behavior: smooth; }}
    html, body {{
      background: var(--desk);
      color: var(--ink);
      font-family: var(--sans);
      font-size: 14px;
      line-height: 1.72;
      -webkit-font-smoothing: antialiased;
    }}

    .topbar {{
      position: sticky;
      top: 0;
      z-index: 60;
      background: rgba(255, 255, 255, 0.96);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--line-strong);
      padding: 8px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }}

    .topbar-left {{ display: flex; align-items: center; gap: 10px; }}
    .doc-stamp {{
      font-family: var(--mono);
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      padding: 3px 8px;
      background: var(--ink);
      color: var(--paper);
    }}
    .doc-sub {{
      font-family: var(--mono);
      font-size: 10.5px;
      color: var(--muted);
      letter-spacing: 0.04em;
    }}

    .nav-group {{
      display: inline-flex;
      border: 1px solid var(--ink);
      background: var(--paper);
    }}
    .nav-tab, .print-btn {{
      font-family: var(--mono);
      font-size: 10.5px;
      letter-spacing: 0.04em;
      text-decoration: none;
      color: var(--ink);
      padding: 5px 10px;
      border: none;
      background: transparent;
      cursor: pointer;
    }}
    .nav-tab + .nav-tab {{ border-left: 1px solid var(--ink); }}
    .nav-tab:hover, .print-btn:hover {{ background: var(--surface-alt); }}
    .print-btn {{ border: 1px solid var(--ink); background: var(--paper); margin-left: 6px; }}

    .desk {{
      padding: 24px 18px 48px 18px;
      display: flex;
      justify-content: center;
    }}
    .sheet {{
      width: 100%;
      max-width: 1240px;
      background: var(--paper);
      border: 1.5px solid var(--line-strong);
      box-shadow: 0 10px 32px rgba(0, 0, 0, 0.07);
    }}

    .doc-header {{
      padding: 24px 32px 20px 32px;
      border-bottom: 1.5px solid var(--line-strong);
      background: var(--paper);
    }}
    .eyebrow {{
      font-family: var(--mono);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--muted);
      margin-bottom: 6px;
    }}
    .doc-title {{
      font-size: 24px;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.25;
      color: var(--ink);
      margin-bottom: 16px;
    }}

    .meta-grid {{
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      border: 1px solid var(--line-strong);
      background: var(--surface);
    }}
    .meta-cell {{ padding: 8px 12px; border-right: 1px solid var(--line); }}
    .meta-cell:last-child {{ border-right: none; }}
    .meta-k {{
      display: block;
      font-family: var(--mono);
      font-size: 9px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--faint);
      margin-bottom: 2px;
    }}
    .meta-v {{ font-family: var(--mono); font-size: 11px; font-weight: 700; color: var(--ink); }}

    /* Weight Allocation Bar & Hover Affordance */
    .weight-strip {{
      margin-top: 12px;
      border: 1px solid var(--line-strong);
      padding: 8px 10px;
      background: var(--paper);
    }}
    .weight-head {{
      display: flex;
      justify-content: space-between;
      font-family: var(--mono);
      font-size: 9px;
      letter-spacing: 0.06em;
      color: var(--muted);
      margin-bottom: 6px;
      flex-wrap: wrap;
      gap: 6px;
    }}
    .weight-bar {{
      display: flex;
      height: 22px;
      border: 1px solid var(--ink);
      overflow: hidden;
      font-family: var(--mono);
      font-size: 9.5px;
      font-weight: 700;
    }}
    .w-seg {{
      display: flex;
      align-items: center;
      justify-content: center;
      border-right: 1px solid var(--paper);
      white-space: nowrap;
      overflow: hidden;
      padding: 0 4px;
      cursor: help;
      transition: opacity 0.12s ease, filter 0.12s ease;
    }}
    .w-seg:hover, .w-seg:focus {{ opacity: 0.86; outline: none; }}
    .w-seg:last-child {{ border-right: none; }}
    .w-core {{ background: #111111; color: #ffffff; }}
    .w-support {{ background: #d4d4d4; color: #111111; }}
    .w-scan {{
      background: repeating-linear-gradient(-45deg, #ffffff, #ffffff 3px, #d0d0d0 3px, #d0d0d0 4.5px);
      color: #2b2b2b;
    }}
    .weight-legend {{
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 6px;
      font-family: var(--mono);
      font-size: 9.5px;
    }}
    .w-pill {{
      padding: 1px 6px;
      border: 1px solid var(--line-strong);
      cursor: help;
      white-space: nowrap;
      transition: transform 0.1s ease, box-shadow 0.1s ease;
    }}
    .w-pill:hover, .w-pill:focus {{
      box-shadow: 0 1px 0 var(--ink);
      transform: translateY(-1px);
      outline: none;
    }}
    .pill-core {{ background: #111111; color: #ffffff; }}
    .pill-support {{ background: var(--surface-alt); color: var(--ink); }}
    .pill-scan {{ background: var(--paper); color: var(--muted); border-style: dashed; }}

    /* Floating Monochrome Stage Tooltip */
    .spec-tooltip {{
      position: fixed;
      z-index: 120;
      width: min(320px, calc(100vw - 24px));
      background: var(--paper);
      border: 1.5px solid var(--ink);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.18);
      pointer-events: none;
      opacity: 0;
      visibility: hidden;
      transition: opacity 0.1s ease;
    }}
    .spec-tooltip.show {{ opacity: 1; visibility: visible; }}
    .spec-tip-head {{
      background: var(--ink);
      color: var(--paper);
      padding: 5px 9px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-family: var(--mono);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.05em;
    }}
    .spec-tip-body {{ padding: 8px 10px; font-size: 12px; line-height: 1.5; }}
    .spec-tip-name {{ font-weight: 700; color: var(--ink); margin-bottom: 3px; }}
    .spec-tip-stats {{
      font-family: var(--mono);
      font-size: 10.5px;
      color: var(--ink-2);
      background: var(--surface);
      border: 1px solid var(--line);
      padding: 3px 6px;
      margin: 5px 0;
    }}
    .spec-tip-ch {{ font-size: 11.2px; color: var(--muted); }}

    .body-grid {{
      display: grid;
      grid-template-columns: 240px minmax(0, 1fr);
    }}
    .toc-rail {{
      border-right: 1px solid var(--line);
      padding: 22px 16px;
      background: var(--surface);
    }}
    .toc-sticky {{ position: sticky; top: 56px; }}
    .toc-head {{
      font-family: var(--mono);
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: var(--muted);
      padding-bottom: 8px;
      margin-bottom: 10px;
      border-bottom: 1px solid var(--line-strong);
    }}
    .toc-list {{ list-style: none; display: flex; flex-direction: column; gap: 5px; }}
    .toc-list a {{
      display: block;
      text-decoration: none;
      font-size: 12px;
      line-height: 1.4;
      color: var(--ink-2);
      padding: 2px 4px;
      border-left: 2px solid transparent;
    }}
    .toc-list a:hover {{ color: var(--ink); border-left-color: var(--ink); background: var(--surface-alt); }}
    .toc-list li.is-part a {{ font-weight: 700; margin-top: 6px; color: var(--ink); }}
    .toc-list li.lvl-3 a {{ padding-left: 14px; font-size: 11.5px; color: var(--muted); }}

    .content-pane {{ padding: 28px 36px 36px 36px; min-width: 0; scroll-margin-top: 64px; }}
    .content-pane h2 {{
      font-size: 16px;
      font-weight: 700;
      letter-spacing: -0.01em;
      margin: 28px 0 12px 0;
      padding-bottom: 6px;
      border-bottom: 1px solid var(--line-strong);
      scroll-margin-top: 64px;
    }}
    .content-pane h2.part-heading {{
      font-size: 17px;
      padding: 8px 14px;
      background: var(--ink);
      color: var(--paper);
      border-bottom: none;
      margin-top: 36px;
    }}
    .content-pane h2:first-child {{ margin-top: 0; }}
    .content-pane h3 {{
      font-size: 14.5px;
      font-weight: 700;
      margin: 22px 0 10px 0;
      color: var(--ink);
      scroll-margin-top: 64px;
    }}
    .content-pane h4 {{ font-size: 13.5px; font-weight: 700; margin: 16px 0 6px 0; color: var(--ink-2); }}
    .content-pane h5, .content-pane h6 {{ font-size: 12.8px; font-weight: 700; margin: 12px 0 4px 0; color: var(--muted); }}
    .content-pane p {{ margin-bottom: 12px; color: var(--ink-2); }}
    .rule {{ border: none; border-top: 1px solid var(--line); margin: 24px 0; }}

    .callout {{
      border-left: 3px solid var(--ink);
      background: var(--surface);
      padding: 10px 14px;
      margin: 14px 0 18px 0;
      font-size: 13px;
      color: var(--ink-2);
    }}
    .spec-list, .spec-olist {{ margin: 8px 0 16px 0; padding-left: 20px; color: var(--ink-2); }}
    .spec-list li, .spec-olist li {{ margin-bottom: 7px; }}
    .spec-list li.sub-item {{ margin-left: 18px; list-style-type: circle; }}

    .chk {{
      display: inline-flex;
      width: 13px;
      height: 13px;
      border: 1px solid var(--ink);
      align-items: center;
      justify-content: center;
      font-family: var(--mono);
      font-size: 9px;
      font-weight: 700;
      margin-right: 4px;
      vertical-align: -1px;
      flex-shrink: 0;
    }}
    .chk.checked {{ background: var(--ink); color: var(--paper); }}

    /* Clean Non-Crushing Spec Tables */
    .table-wrap {{ overflow-x: auto; margin: 14px 0 20px 0; border: 1px solid var(--line-strong); }}
    table.spec-table {{ width: 100%; border-collapse: collapse; font-size: 12.5px; }}
    table.spec-table th {{
      font-family: var(--mono);
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      text-align: left;
      padding: 8px 10px;
      background: var(--surface);
      border-bottom: 1px solid var(--line-strong);
      color: var(--ink);
      white-space: nowrap;
    }}
    table.spec-table td {{
      padding: 8px 10px;
      border-bottom: 1px solid var(--line);
      vertical-align: top;
      color: var(--ink-2);
      word-break: normal;
      overflow-wrap: break-word;
    }}
    table.spec-table tbody tr:hover {{ background: #fafafa; }}
    table.spec-table tr:last-child td {{ border-bottom: none; }}
    .col-nowrap {{ white-space: nowrap; width: 1%; }}
    .col-num {{ text-align: right; }}
    .mono-val {{ font-family: var(--mono); font-size: 11.5px; color: var(--ink); }}

    code {{
      font-family: var(--mono);
      font-size: 11.8px;
      background: var(--surface);
      border: 1px solid var(--line);
      padding: 1px 4px;
      overflow-wrap: break-word;
    }}
    .code-block {{
      background: var(--surface);
      border: 1px solid var(--line-strong);
      padding: 12px 14px;
      overflow-x: auto;
      margin: 14px 0;
      font-family: var(--mono);
      font-size: 12px;
      line-height: 1.5;
    }}
    .code-block code {{ border: none; background: transparent; padding: 0; }}
    .ext-link {{
      color: var(--ink);
      text-decoration: underline;
      text-underline-offset: 2px;
      overflow-wrap: anywhere;
    }}

    .cite-chip {{
      appearance: none;
      display: inline-block;
      font-family: var(--mono);
      font-size: 10.5px;
      font-weight: 700;
      padding: 0 5px;
      margin: 0 1px;
      border: 1px solid var(--ink);
      background: var(--paper);
      color: var(--ink);
      cursor: pointer;
      vertical-align: 1px;
      white-space: nowrap;
      line-height: 1.55;
      transition: background 0.12s ease, color 0.12s ease;
    }}
    .cite-chip:hover, .cite-chip.active {{ background: var(--ink); color: var(--paper); }}
    .cite-missing {{ border-style: dashed; color: var(--muted); cursor: default; }}

    .local-chip {{
      display: inline-block;
      font-family: var(--mono);
      font-size: 10.5px;
      font-weight: 600;
      padding: 1px 6px;
      border: 1px solid var(--ink);
      background: var(--surface);
      color: var(--ink);
      overflow-wrap: anywhere;
    }}
    .badge {{
      display: inline-block;
      font-family: var(--mono);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.04em;
      padding: 1px 6px;
      vertical-align: 1px;
      white-space: nowrap;
      line-height: 1.45;
    }}
    .badge-solid {{ background: var(--ink); color: var(--paper); border: 1px solid var(--ink); }}
    .badge-outline {{ background: var(--paper); color: var(--ink); border: 1px solid var(--ink); }}
    .badge-dashed {{ background: var(--surface); color: var(--ink); border: 1px dashed var(--ink); }}
    .badge-dim {{ background: var(--surface-alt); color: var(--ink); border: 1px solid var(--muted); }}

    .st-tag {{
      display: inline-block;
      font-family: var(--mono);
      font-size: 10px;
      font-weight: 700;
      padding: 1px 5px;
      border: 1px solid var(--line-strong);
      background: var(--surface);
      color: var(--ink);
      white-space: nowrap;
      cursor: help;
    }}

    /* Part III Interactive Filter Bar, Evidence Table & Cards */
    .filter-bar {{
      border: 1px solid var(--line-strong);
      background: var(--surface);
      padding: 10px 12px;
      margin: 14px 0 18px 0;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }}
    .flt-row {{ display: flex; align-items: flex-start; gap: 10px; }}
    .flt-label {{
      font-family: var(--mono);
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: var(--muted);
      padding-top: 3px;
      min-width: 46px;
    }}
    .flt-group {{ display: flex; flex-wrap: wrap; gap: 5px; }}
    .flt-btn {{
      appearance: none;
      font-family: var(--mono);
      font-size: 10px;
      font-weight: 600;
      padding: 2px 7px;
      border: 1px solid var(--line-strong);
      background: var(--paper);
      color: var(--ink);
      cursor: pointer;
      white-space: nowrap;
    }}
    .flt-btn:hover {{ background: var(--surface-alt); }}
    .flt-btn.active {{ background: var(--ink); color: var(--paper); }}

    .ev-tbl-title {{ font-weight: 600; color: var(--ink); line-height: 1.45; }}
    .ev-tbl-sub {{ font-size: 11.5px; color: var(--muted); margin-top: 2px; line-height: 1.45; }}
    .ev-auth {{ color: var(--muted); }}
    .ev-gap-cell {{ color: var(--muted); }}

    .ev-cards {{ display: flex; flex-direction: column; gap: 14px; margin: 12px 0 22px 0; }}
    .ev-card {{
      border: 1px solid var(--line-strong);
      background: var(--paper);
      break-inside: avoid;
    }}
    .ev-card-head {{
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      padding: 7px 12px;
      background: var(--surface);
      border-bottom: 1px solid var(--line);
    }}
    .ev-card-badges {{ display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }}
    .ev-card-meta {{ font-family: var(--mono); font-size: 10.5px; color: var(--muted); }}
    .ev-card-link {{ font-family: var(--mono); font-size: 10.5px; max-width: 100%; }}
    .ev-card-title {{
      padding: 10px 14px 4px 14px;
      font-size: 13.5px;
      font-weight: 700;
      color: var(--ink);
      line-height: 1.45;
    }}
    .ev-card-quote {{
      margin: 8px 14px 10px 14px;
      padding: 8px 12px;
      border-left: 3px solid var(--ink);
      background: var(--surface);
      font-size: 12.5px;
      line-height: 1.6;
      color: var(--ink-2);
    }}
    .ev-card-specs {{
      border-top: 1px solid var(--line);
      margin: 0 14px 12px 14px;
      padding-top: 6px;
    }}
    .ev-spec-row {{
      display: grid;
      grid-template-columns: 118px minmax(0, 1fr);
      gap: 10px;
      padding: 5px 0;
      border-bottom: 1px dashed var(--line);
      font-size: 12.5px;
      line-height: 1.6;
    }}
    .ev-spec-row:last-child {{ border-bottom: none; padding-bottom: 0; }}
    .ev-spec-k {{
      font-family: var(--mono);
      font-size: 10.5px;
      font-weight: 700;
      color: var(--ink);
      padding-top: 2px;
    }}
    .ev-spec-v {{ color: var(--ink-2); min-width: 0; overflow-wrap: break-word; }}
    .is-hidden {{ display: none !important; }}

    .checklist-box {{
      border: 1px solid var(--line-strong);
      background: var(--surface);
      padding: 12px 16px;
      margin: 12px 0 20px 0;
    }}
    .chk-list {{ list-style: none; display: flex; flex-direction: column; gap: 9px; }}
    .chk-list li {{ font-size: 12.8px; color: var(--ink-2); line-height: 1.55; }}
    .chk-sub {{ margin: 4px 0 0 22px; font-size: 12px; color: var(--muted); }}

    .title-block {{
      display: grid;
      grid-template-columns: 1.5fr 1fr 1fr 0.8fr;
      border-top: 1.5px solid var(--line-strong);
      background: var(--surface);
      font-family: var(--mono);
    }}
    .tb-cell {{ padding: 8px 12px; border-right: 1px solid var(--line-strong); }}
    .tb-cell:last-child {{ border-right: none; }}
    .tb-k {{ display: block; font-size: 8.5px; color: var(--faint); letter-spacing: 0.08em; text-transform: uppercase; }}
    .tb-v {{ font-size: 10.5px; font-weight: 700; color: var(--ink); }}

    .ev-drawer {{
      position: fixed;
      right: 20px;
      bottom: 20px;
      width: min(460px, calc(100vw - 32px));
      background: var(--paper);
      border: 1.5px solid var(--ink);
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.18);
      display: none;
      z-index: 90;
    }}
    .ev-drawer.open {{ display: block; }}
    .ev-drawer-head {{
      padding: 8px 12px;
      background: var(--ink);
      color: var(--paper);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-family: var(--mono);
      font-size: 11px;
      font-weight: 700;
    }}
    .ev-close {{
      background: transparent;
      border: 1px solid rgba(255,255,255,0.45);
      color: #ffffff;
      font-family: var(--mono);
      font-size: 10px;
      padding: 2px 6px;
      cursor: pointer;
    }}
    .ev-drawer-body {{ padding: 12px 14px; font-size: 12.5px; line-height: 1.55; max-height: 70vh; overflow-y: auto; }}
    .ev-title {{ font-weight: 700; margin-bottom: 6px; color: var(--ink); }}
    .ev-meta {{ font-family: var(--mono); font-size: 10px; color: var(--muted); margin-bottom: 8px; }}
    .ev-quote {{
      border-left: 2.5px solid var(--ink);
      background: var(--surface);
      padding: 8px 10px;
      font-size: 12px;
      color: var(--ink-2);
      margin-bottom: 8px;
    }}
    .ev-deep-box {{
      border: 1px solid var(--line-strong);
      background: var(--paper);
      padding: 8px 10px;
      margin-bottom: 8px;
      font-size: 11.8px;
    }}
    .ev-deep-row {{ margin-bottom: 5px; }}
    .ev-deep-row:last-child {{ margin-bottom: 0; }}
    .ev-deep-k {{ font-family: var(--mono); font-size: 9.5px; font-weight: 700; letter-spacing: 0.04em; color: var(--ink); text-transform: uppercase; margin-right: 4px; }}
    .ev-src {{ font-family: var(--mono); font-size: 10.5px; word-break: break-all; }}

    @media (max-width: 900px) {{
      .meta-grid {{ grid-template-columns: repeat(2, 1fr); }}
      .meta-cell {{ border-bottom: 1px solid var(--line); }}
      .body-grid {{ grid-template-columns: 1fr; }}
      .toc-rail {{ border-right: none; border-bottom: 1px solid var(--line); }}
      .content-pane {{ padding: 20px; }}
      .ev-spec-row {{ grid-template-columns: 1fr; gap: 2px; }}
      .title-block {{ grid-template-columns: 1fr 1fr; }}
    }}

    @media print {{
      body {{ background: #ffffff; font-size: 10.5pt; }}
      .topbar, .toc-rail, .ev-drawer, .filter-bar, .spec-tooltip {{ display: none !important; }}
      .desk {{ padding: 0; }}
      .sheet {{ border: none; box-shadow: none; max-width: 100%; }}
      .body-grid {{ grid-template-columns: 1fr; }}
      .content-pane {{ padding: 12px 0; }}
      .doc-header {{ padding: 0 0 14px 0; }}
      .is-hidden {{ display: block !important; }}
      tr.is-hidden {{ display: table-row !important; }}
    }}
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-left">
      <span class="doc-stamp">ZR-WF-001</span>
      <span class="doc-sub">{run_id} · {mode_label} · UNIFIED TECHNICAL SPEC</span>
    </div>
    <div style="display:flex; align-items:center; flex-wrap:wrap; gap:4px;">
      <nav class="nav-group" aria-label="In-Document Section Jump">
        {nav_links}
      </nav>
      <button type="button" class="print-btn" onclick="window.print()">PRINT / PDF</button>
    </div>
  </header>

  <main class="desk">
    <article class="sheet">
      <div class="doc-header">
        <div class="eyebrow">ZRESEARCH UNIFIED DELIVERABLE · MONOCHROME TECHNICAL SPEC SHEET · REV 1.4</div>
        <h1 class="doc-title">{heading_title}</h1>
        <div class="meta-grid">
          <div class="meta-cell">
            <span class="meta-k">WORKFLOW MODE</span>
            <span class="meta-v">{mode_label}</span>
          </div>
          <div class="meta-cell">
            <span class="meta-k">TIME WINDOW / DEPTH</span>
            <span class="meta-v">{time_window} · {depth}</span>
          </div>
          <div class="meta-cell">
            <span class="meta-k">WEIGHT PROFILE</span>
            <span class="meta-v">{weight_profile}</span>
          </div>
          <div class="meta-cell">
            <span class="meta-k">VERIFICATION (V1)</span>
            <span class="meta-v">{verify_badge}</span>
          </div>
        </div>
        {weight_strip_html}
      </div>

      <div class="body-grid">
        <aside class="toc-rail">
          <div class="toc-sticky">
            <div class="toc-head">CONTENTS / INDEX</div>
            <ul class="toc-list">
              {toc_html}
            </ul>
          </div>
        </aside>

        <section class="content-pane" id="part-i-start">
          {body_html}
        </section>
      </div>

      <footer class="title-block">
        <div class="tb-cell">
          <span class="tb-k">DOCUMENT / TOPIC</span>
          <span class="tb-v">{topic_short}</span>
        </div>
        <div class="tb-cell">
          <span class="tb-k">SPEC ENGINE</span>
          <span class="tb-v">ZR-WF-001 · REV 1.4</span>
        </div>
        <div class="tb-cell">
          <span class="tb-k">GENERATED AT (UTC)</span>
          <span class="tb-v">{timestamp}</span>
        </div>
        <div class="tb-cell">
          <span class="tb-k">EVIDENCE CARDS</span>
          <span class="tb-v">{ev_count} CARDS</span>
        </div>
      </footer>
    </article>
  </main>

  <div class="spec-tooltip" id="specTooltip" role="tooltip" aria-hidden="true">
    <div class="spec-tip-head">
      <span id="tipStage"></span>
      <span id="tipTier"></span>
    </div>
    <div class="spec-tip-body">
      <div class="spec-tip-name" id="tipName"></div>
      <div class="spec-tip-stats" id="tipStats"></div>
      <div class="spec-tip-ch" id="tipChannels"></div>
    </div>
  </div>

  <aside class="ev-drawer" id="evDrawer" aria-live="polite">
    <div class="ev-drawer-head">
      <span id="evHeadId">EVIDENCE INSPECTOR</span>
      <button type="button" class="ev-close" id="evCloseBtn">CLOSE [ESC]</button>
    </div>
    <div class="ev-drawer-body">
      <div class="ev-title" id="evTitle"></div>
      <div class="ev-meta" id="evMeta"></div>
      <div class="ev-quote" id="evQuote"></div>
      <div class="ev-deep-box" id="evDeepBox" style="display:none;"></div>
      <div class="ev-src" id="evSrc"></div>
    </div>
  </aside>

  <script>
    (function () {{
      var EVIDENCE = {evidence_json};
      var STAGE_NAMES = {stage_names_json};
      var drawer = document.getElementById('evDrawer');
      var headId = document.getElementById('evHeadId');
      var titleEl = document.getElementById('evTitle');
      var metaEl = document.getElementById('evMeta');
      var quoteEl = document.getElementById('evQuote');
      var deepBox = document.getElementById('evDeepBox');
      var srcEl = document.getElementById('evSrc');
      var closeBtn = document.getElementById('evCloseBtn');
      var activeBtn = null;

      /* 1. Floating Monochrome Stage Tooltip */
      var tip = document.getElementById('specTooltip');
      var tipStage = document.getElementById('tipStage');
      var tipTier = document.getElementById('tipTier');
      var tipName = document.getElementById('tipName');
      var tipStats = document.getElementById('tipStats');
      var tipChannels = document.getElementById('tipChannels');

      function showStageTip(el) {{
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
        if (top + th > window.innerHeight - 10 && r.top - th - 8 > 10) {{
          top = r.top - th - 8;
        }}
        tip.style.left = Math.round(left) + 'px';
        tip.style.top = Math.round(top) + 'px';
      }}

      function hideStageTip() {{
        tip.classList.remove('show');
        tip.setAttribute('aria-hidden', 'true');
      }}

      document.querySelectorAll('.has-stage-tip').forEach(function (el) {{
        el.addEventListener('mouseenter', function () {{ showStageTip(el); }});
        el.addEventListener('mouseleave', hideStageTip);
        el.addEventListener('focus', function () {{ showStageTip(el); }});
        el.addEventListener('blur', hideStageTip);
      }});

      /* 2. Part III Interactive Stage & Depth Filter */
      var curStage = 'ALL';
      var curDepth = 'ALL';
      function applyFilters() {{
        document.querySelectorAll('.ev-filterable').forEach(function (node) {{
          var stOk = (curStage === 'ALL') || (node.getAttribute('data-stage') === curStage);
          var dpOk = (curDepth === 'ALL') || (node.getAttribute('data-depth') === curDepth);
          if (stOk && dpOk) {{
            node.classList.remove('is-hidden');
          }} else {{
            node.classList.add('is-hidden');
          }}
        }});
      }}

      document.querySelectorAll('[data-flt-stage]').forEach(function (btn) {{
        btn.addEventListener('click', function () {{
          curStage = btn.getAttribute('data-flt-stage');
          document.querySelectorAll('[data-flt-stage]').forEach(function (b) {{ b.classList.remove('active'); }});
          btn.classList.add('active');
          applyFilters();
        }});
      }});
      document.querySelectorAll('[data-flt-depth]').forEach(function (btn) {{
        btn.addEventListener('click', function () {{
          curDepth = btn.getAttribute('data-flt-depth');
          document.querySelectorAll('[data-flt-depth]').forEach(function (b) {{ b.classList.remove('active'); }});
          btn.classList.add('active');
          applyFilters();
        }});
      }});

      /* 3. Interactive Citation Drawer */
      function addDeepRow(label, val) {{
        if (!val) return;
        var row = document.createElement('div');
        row.className = 'ev-deep-row';
        var k = document.createElement('span');
        k.className = 'ev-deep-k';
        k.textContent = label + ':';
        var v = document.createElement('span');
        v.textContent = val;
        row.appendChild(k);
        row.appendChild(v);
        deepBox.appendChild(row);
      }}

      function closeDrawer() {{
        drawer.classList.remove('open');
        if (activeBtn) {{
          activeBtn.classList.remove('active');
          activeBtn = null;
        }}
      }}

      document.querySelectorAll('.cite-chip[data-cid]').forEach(function (btn) {{
        btn.addEventListener('click', function () {{
          var cid = btn.getAttribute('data-cid');
          var item = EVIDENCE[cid];
          if (!item) return;
          if (activeBtn) activeBtn.classList.remove('active');
          activeBtn = btn;
          btn.classList.add('active');
          var rdLabel = item.read_depth === 'deep' ? 'DEEP READ' : (item.degraded_reason ? 'DEGRADED' : 'SNIPPET');
          var stName = STAGE_NAMES[item.stage] || item.stage;
          var grdTag = item.quote_grounding && item.quote_grounding.status === 'VERIFIED' ? ' · GRD✓' : '';
          var rcsSub = item.rcs_breakdown ? (' (R' + item.rcs_breakdown.rel + '/A' + item.rcs_breakdown.auth + '/T' + item.rcs_breakdown.rec + ')') : '';
          headId.textContent = 'EVIDENCE · [' + cid + '] · RCS ' + item.rcs_score + '/10' + grdTag + ' · ' + rdLabel;
          titleEl.textContent = item.title || cid;
          metaEl.textContent = 'STAGE: ' + item.stage + ' (' + stName + ') · RCS: ' + item.rcs_score + rcsSub + ' · DATE: ' + (item.date || 'N/A') + ' · AUTH: ' + (item.authority || 'N/A') + (item.snapshot_sha256 ? ' · SHA256: ' + item.snapshot_sha256.slice(0, 12) : '');
          quoteEl.textContent = item.quote || '';
          deepBox.textContent = '';
          if (item.read_depth === 'deep') {{
            addDeepRow('MECHANISM', item.method_details);
            addDeepRow('METRICS', item.key_metrics);
            addDeepRow('LIMITATIONS', item.limitations);
            deepBox.style.display = 'block';
          }} else if (item.degraded_reason) {{
            addDeepRow('DEGRADED', item.degraded_reason);
            deepBox.style.display = 'block';
          }} else {{
            deepBox.style.display = 'none';
          }}
          srcEl.textContent = '';
          if (item.source && /^https?:\\/\\//.test(item.source)) {{
            var a = document.createElement('a');
            a.className = 'ext-link';
            a.href = item.source;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = item.source;
            srcEl.appendChild(a);
          }} else {{
            srcEl.textContent = 'SOURCE: ' + (item.source || 'N/A');
          }}
          drawer.classList.add('open');
        }});
      }});

      closeBtn.addEventListener('click', closeDrawer);
      document.addEventListener('keydown', function (e) {{
        if (e.key === 'Escape') {{
          closeDrawer();
          hideStageTip();
        }}
      }});
    }})();
  </script>
</body>
</html>
"""


def render_unified_report(run_dir, state, evidence, verify_summary, cross=None, xdom_cards=None):
    out_dir = state["outputs_dir"]
    md_path = os.path.join(out_dir, "report.md")
    html_path = os.path.join(out_dir, "report.html")
    if not os.path.isfile(md_path):
        return None

    with open(md_path, "r", encoding="utf-8", errors="replace") as f:
        md_text = f.read()

    if cross is None:
        cross_path = os.path.join(run_dir, "cross_findings.json")
        if os.path.isfile(cross_path):
            try:
                with open(cross_path, "r", encoding="utf-8") as cf:
                    cross = json.load(cf)
            except Exception:
                cross = []
        else:
            cross = []

    if xdom_cards is None:
        xd_path = os.path.join(run_dir, "cross_domain_store.json")
        if os.path.isfile(xd_path):
            try:
                with open(xd_path, "r", encoding="utf-8") as xf:
                    xdom_cards = json.load(xf)
            except Exception:
                xdom_cards = []
        else:
            xdom_cards = []

    ev_map = dict((e["id"], e) for e in evidence)
    for xd in (xdom_cards or []):
        ev_map[xd["id"]] = {
            "id": xd["id"],
            "stage": "XDOM",
            "title": "[跨领域 · {}] {}".format(xd.get("source_domain", ""), xd.get("mechanism_title", "")),
            "source": xd.get("source", ""),
            "date": xd.get("date", ""),
            "authority": xd.get("authority") or xd.get("source_domain", ""),
            "rcs_score": xd.get("rcs_score", 8.0),
            "read_depth": "deep",
            "quote": xd.get("quote", ""),
            "method_details": "同构映射：{}".format(xd.get("isomorphic_mapping", "")),
            "key_metrics": "迁移假设 (INFERRED_HYPOTHESIS)：{}".format(xd.get("transfer_hypothesis", "")),
            "limitations": "失效边界：{}".format(xd.get("mismatch_bounds", "")),
            "snapshot_sha256": xd.get("snapshot_sha256", ""),
            "quote_grounding": xd.get("quote_grounding"),
            "rcs_breakdown": xd.get("rcs_breakdown")
        }
    valid_ext_ids = set(ev_map.keys())

    # Split off auto-generated Part III so HTML renders it as crisp interactive cards + table
    marker_idx = md_text.find(APPENDIX_MARKER)
    if marker_idx != -1:
        main_md = md_text[:marker_idx].rstrip()
        parsed_title, main_html, toc, part_anchors = markdown_to_html(main_md, valid_ext_ids)
        part3_html, toc_add, p3_anchor = build_part3_html(state, evidence, cross, valid_ext_ids, xdom_cards=xdom_cards)
        body_html = main_html + "\n" + part3_html
        toc.extend(toc_add)
        part_anchors["part3"] = p3_anchor
    else:
        parsed_title, body_html, toc, part_anchors = markdown_to_html(md_text, valid_ext_ids)

    heading_title = parsed_title or state.get("topic", "zResearch Report")

    toc_items = []
    for item in toc:
        cls = "lvl-{}".format(item["level"])
        if item.get("is_part"):
            cls += " is-part"
        toc_items.append('<li class="{0}"><a href="#{1}">{2}</a></li>'.format(
            cls, esc(item["id"]), esc(item["title"])
        ))
    toc_html = "\n".join(toc_items) if toc_items else '<li><a href="#">Overview</a></li>'

    if "part1" not in part_anchors and body_html.strip():
        part_anchors["part1"] = "part-i-start"

    nav_links = []
    if "part1" in part_anchors:
        nav_links.append('<a class="nav-tab" href="#{}">Part I · 领域调研</a>'.format(esc(part_anchors["part1"])))
    if "part2" in part_anchors:
        nav_links.append('<a class="nav-tab" href="#{}">Part II · 演进建议</a>'.format(esc(part_anchors["part2"])))
    if "part3" in part_anchors:
        nav_links.append('<a class="nav-tab" href="#{}">Part III · 证据与核验</a>'.format(esc(part_anchors["part3"])))
    if not nav_links:
        nav_links.append('<a class="nav-tab" href="#">TOP</a>')

    mode_label = "M1 (空目录探索)" if state.get("mode") == "M1" else "M2 (项目演进对标)"
    topic_short = state.get("topic", "")
    if len(topic_short) > 32:
        topic_short = topic_short[:32] + "…"

    stage_names = dict((k, v["short"]) for k, v in STAGE_META.items())
    stage_names["XDOM"] = "跨领域同构启发 (INFERRED_HYPOTHESIS)"

    depth_tag = str(state.get("depth", "standard")).upper()
    if state.get("critic_enabled"):
        depth_tag += " · R1"
    if state.get("cross_domain"):
        depth_tag += " + XDOM"

    html_out = HTML_TEMPLATE.format(
        page_title=esc("{} · zResearch Technical Report".format(state.get("topic", "Report"))),
        run_id=esc(state.get("run_id", "")),
        mode_label=esc(mode_label),
        nav_links="\n        ".join(nav_links),
        heading_title=esc(heading_title),
        time_window=esc(state.get("time_window") or "不限"),
        depth=esc(depth_tag),
        weight_profile=esc(str(state.get("weight_profile", "balanced")).upper()),
        verify_badge=esc(verify_summary),
        weight_strip_html=build_weight_strip_html(state, evidence),
        toc_html=toc_html,
        body_html=body_html,
        topic_short=esc(topic_short),
        timestamp=esc(state.get("last_rendered_at", state.get("created_at", ""))),
        ev_count=len(evidence),
        evidence_json=json.dumps(ev_map, ensure_ascii=False).replace("</", "<\\/"),
        stage_names_json=json.dumps(stage_names, ensure_ascii=False).replace("</", "<\\/")
    )

    with open(html_path, "w", encoding="utf-8") as f:
        f.write(html_out)
    return html_path
