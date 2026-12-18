#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ZR-WF-001 v1.4 Deterministic Grounding, Provenance-Aware Snapshots, True RCS Scoring,
Canonical URL Dedup, Content-Aware P0 Privacy Fingerprints, and BM25 Claim Audit.

100% Python 3.6+ stdlib only (zero external dependencies).
"""

import difflib
import hashlib
import json
import math
import os
import random
import re
import unicodedata
from datetime import datetime
from urllib.parse import parse_qsl, urlparse

try:
    import fcntl
except ImportError:
    fcntl = None

QUOTE_GROUNDING_THRESHOLD = 0.90
DEEP_SNAPSHOT_MIN_BYTES = 800
STAGE_DEEP_MIN_BYTES = {
    "S1": 800, "S2": 2000, "S3": 2000, "S4": 2000, "S5": 2000, "S6": 2000,
    "S7": 800, "S8": 800, "S9": 800, "S*": 1500, "XDOM": 1500
}
TRUSTED_DEEP_PROVENANCES = ("engine_fetch", "host_tool")
PROVENANCE_RANK = {"engine_fetch": 3, "host_tool": 2, "agent_supplied": 1}
QUOTE_MIN_CHARS_EN = 40
QUOTE_MIN_CHARS_CJK = 20
QUOTE_MAX_SPLICE_SPAN = 2000
DEFAULT_MIN_AUTH = 5.5
CITE_PREC_THRESHOLD = 0.85
CLAIM_VERDICTS = ("SUPPORTED", "PARTIAL", "UNSUPPORTED")


def get_stage_deep_min_bytes(stage):
    return STAGE_DEEP_MIN_BYTES.get(str(stage or "").upper(), DEEP_SNAPSHOT_MIN_BYTES)


def normalize_provenance(raw):
    p = str(raw or "").strip().lower()
    if p in PROVENANCE_RANK:
        return p
    return "agent_supplied"

TRACKING_PARAMS = set([
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "fbclid", "gclid", "mc_cid", "mc_eid", "ref", "source", "spm", "from"
])


def utc_now():
    return datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_hex(data_bytes):
    return hashlib.sha256(data_bytes).hexdigest()


# =========================================================================
# 1. CANONICAL SOURCE URL NORMALIZATION & ANCHOR NORMALIZATION
# =========================================================================

def canonicalize_source_key(source):
    raw = str(source or "").strip()
    if not raw:
        return ""

    m_arxiv = re.search(r"arxiv\.org/(?:abs|html|pdf)/(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?", raw, re.I)
    if not m_arxiv:
        m_arxiv = re.match(r"^arxiv:(\d{4}\.\d{4,5})(?:v\d+)?$", raw, re.I)
    if m_arxiv:
        return "arxiv:" + m_arxiv.group(1)

    m_doi = re.search(r"(?:doi\.org/|doi:\s*)(10\.\d{4,9}/[^\s?#]+)", raw, re.I)
    if m_doi:
        return "doi:" + re.sub(r"[.,;)]+$", "", m_doi.group(1)).lower()

    m_gh = re.search(
        r"github\.com/([^/\s?#]+)/([^/\s?#]+)(?:/(issues|pull|discussions)/(\d+)|/releases/tag/([^/\s?#]+))?",
        raw, re.I
    )
    if m_gh:
        owner = m_gh.group(1).lower()
        repo = re.sub(r"\.git$", "", m_gh.group(2), flags=re.I).lower()
        if m_gh.group(3) and m_gh.group(4):
            return "github:{}/{}/{}/{}".format(owner, repo, m_gh.group(3).lower(), m_gh.group(4))
        if m_gh.group(5):
            return "github:{}/{}/release/{}".format(owner, repo, m_gh.group(5).lower())
        return "github:{}/{}".format(owner, repo)

    if re.match(r"^https?://", raw, re.I):
        try:
            u = urlparse(raw)
            host = (u.hostname or "").lower()
            if host.startswith("www."):
                host = host[4:]
            pathname = (u.path or "").rstrip("/")
            kept = [(k, v) for k, v in parse_qsl(u.query, keep_blank_values=True) if k.lower() not in TRACKING_PARAMS]
            kept.sort()
            qs = ("?" + "&".join("{}={}".format(k, v) for k, v in kept)) if kept else ""
            return "url:{}{}{}".format(host, pathname, qs)
        except Exception:
            pass

    return "raw:" + re.sub(r"\s+", " ", raw.lower())


def normalize_anchor_key(anchor):
    s = unicodedata.normalize("NFKC", str(anchor or "")).lower()
    return re.sub(r"[\s_\-\./·]+", "", s)


# =========================================================================
# 2. CONTENT-ADDRESSED SNAPSHOT STORE (SHA-256)
# =========================================================================

def html_to_readable_text(raw):
    s = str(raw or "")
    s = re.sub(r"<script[\s\S]*?</script>", " ", s, flags=re.I)
    s = re.sub(r"<style[\s\S]*?</style>", " ", s, flags=re.I)
    s = re.sub(r"<nav[\s\S]*?</nav>", " ", s, flags=re.I)
    s = re.sub(r"<footer[\s\S]*?</footer>", " ", s, flags=re.I)
    s = re.sub(r"<(h[1-6]|p|div|section|article|li|tr|br|blockquote)[^>]*>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    for ent, rep in (("&nbsp;", " "), ("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", '"'), ("&#39;", "'")):
        s = s.replace(ent, rep)
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in s.splitlines()]
    return "\n".join([ln for ln in lines if ln])


def index_document_sections(text):
    lines = str(text or "").splitlines()
    sections = []
    pat = re.compile(
        r"^(Abstract|Introduction|Related Work|Method|Methodology|Architecture|Implementation|"
        r"Experiments?|Evaluation|Results|Ablation|Discussion|Limitations?|Conclusion|References|"
        r"Appendix|Claim\s+1|Table\s+\d+|TABLE\s+[IVX\d]+|\d+(\.\d+)?[\s\.]+[A-Z\u4e00-\u9fff]|CHAPTER\s+\d+)",
        re.I
    )
    for i, raw in enumerate(lines, 1):
        s = raw.strip()
        if 3 <= len(s) <= 110 and pat.match(s):
            sections.append({"line": i, "heading": s})
    return len(lines), sections[:40]


def _write_atomic(path_str, content):
    parent = os.path.dirname(path_str)
    if parent and not os.path.isdir(parent):
        os.makedirs(parent, exist_ok=True)
    tmp = path_str + ".tmp.{}.{}".format(os.getpid(), id(content) & 0xFFFF)
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(content)
    os.replace(tmp, path_str)


def store_snapshot(run_dir, url, text, title="", status_code=200, content_type="text/plain", provenance="agent_supplied"):
    snap_dir = os.path.join(run_dir, "snapshots")
    if not os.path.isdir(snap_dir):
        os.makedirs(snap_dir, exist_ok=True)
    clean_text = str(text or "")
    raw_bytes = clean_text.encode("utf-8")
    digest = sha256_hex(raw_bytes)
    rel_path = os.path.join("snapshots", digest + ".txt")
    abs_path = os.path.join(run_dir, rel_path)
    if not os.path.isfile(abs_path):
        _write_atomic(abs_path, clean_text)

    prov = normalize_provenance(provenance)
    entry = {
        "sha256": digest,
        "rel_path": rel_path.replace("\\", "/"),
        "url": str(url or ""),
        "title": str(title or ""),
        "status_code": int(status_code or 200),
        "content_type": str(content_type or "text/plain"),
        "provenance": prov,
        "bytes": len(raw_bytes),
        "captured_at": utc_now()
    }

    lock_path = os.path.join(snap_dir, ".zr_snapshots.lock")
    index_path = os.path.join(snap_dir, "index.json")
    lf = open(lock_path, "a+")
    try:
        if fcntl is not None:
            fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
        idx = {}
        if os.path.isfile(index_path):
            try:
                with open(index_path, "r", encoding="utf-8") as f:
                    idx = json.load(f) or {}
            except Exception:
                idx = {}
        prev = idx.get(digest)
        if prev and PROVENANCE_RANK.get(prev.get("provenance"), 0) > PROVENANCE_RANK.get(prov, 0):
            entry["provenance"] = prev["provenance"]
        idx[digest] = entry
        _write_atomic(index_path, json.dumps(idx, ensure_ascii=False, indent=2) + "\n")
    finally:
        if fcntl is not None:
            try:
                fcntl.flock(lf.fileno(), fcntl.LOCK_UN)
            except Exception:
                pass
        lf.close()
    return entry


def read_snapshot(run_dir, sha):
    safe = re.sub(r"[^a-f0-9]", "", str(sha or "").lower())
    if len(safe) != 64:
        return None
    abs_path = os.path.join(run_dir, "snapshots", safe + ".txt")
    if not os.path.isfile(abs_path):
        return None
    with open(abs_path, "r", encoding="utf-8", errors="replace") as f:
        content = f.read()
    idx_path = os.path.join(run_dir, "snapshots", "index.json")
    meta = {"sha256": safe, "rel_path": "snapshots/{}.txt".format(safe)}
    if os.path.isfile(idx_path):
        try:
            with open(idx_path, "r", encoding="utf-8") as f:
                idx = json.load(f) or {}
            if safe in idx:
                meta = idx[safe]
        except Exception:
            pass
    integrity_ok = (sha256_hex(content.encode("utf-8")) == safe)
    return {"meta": meta, "content": content, "integrity_ok": integrity_ok}


def find_snapshot_by_url(run_dir, url, trusted_only=True):
    target = str(url or "").strip().rstrip("/")
    if not target:
        return None
    idx_path = os.path.join(run_dir, "snapshots", "index.json")
    if not os.path.isfile(idx_path):
        return None
    try:
        with open(idx_path, "r", encoding="utf-8") as f:
            idx = json.load(f) or {}
    except Exception:
        return None
    entries = list(idx.values())
    for meta in reversed(entries):
        if not meta or not meta.get("sha256") or int(meta.get("status_code", 200)) >= 400:
            continue
        if trusted_only and meta.get("provenance") not in TRUSTED_DEEP_PROVENANCES:
            continue
        if str(meta.get("url", "")).strip().rstrip("/") == target:
            snap = read_snapshot(run_dir, meta["sha256"])
            if snap and snap["integrity_ok"]:
                return snap
    return None


# =========================================================================
# 3. QUOTE GROUNDING & NUMERIC METRIC GROUNDING
# =========================================================================

def normalize_for_grounding(text):
    s = unicodedata.normalize("NFKC", str(text or "")).lower()
    s = re.sub(r"[`*_~#>|]", " ", s)
    s = re.sub(r"[\u2018\u2019\u201A\u201B]", "'", s)
    s = re.sub(r"[\u201C\u201D\u201E\u201F]", '"', s)
    s = re.sub(r"[\u2010-\u2015\u2212]", "-", s)
    s = re.sub(r"[\u00A0\u2000-\u200B\u3000]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _best_segment_match(seg, haystack, min_pos=0):
    if not seg or not haystack:
        return 0.0, "", -1, -1
    exact_after = haystack.find(seg, max(0, min_pos))
    if exact_after != -1:
        return 1.0, seg, exact_after, exact_after + len(seg)
    exact_any = haystack.find(seg) if min_pos > 0 else -1
    if exact_any != -1:
        return 1.0, seg, exact_any, exact_any + len(seg)

    seg_alnum = re.sub(r"\s+", " ", re.sub(r"[^\w\s]+", " ", seg)).strip()
    hay_alnum = re.sub(r"\s+", " ", re.sub(r"[^\w\s]+", " ", haystack)).strip()
    if len(seg_alnum) >= 8:
        al_idx = hay_alnum.find(seg_alnum)
        if al_idx != -1:
            anchor = seg[:min(10, len(seg))]
            approx = haystack.find(anchor, max(0, min_pos))
            pos = approx if approx != -1 else min(len(haystack), int((float(al_idx) / max(1, len(hay_alnum))) * len(haystack)))
            return 0.97, seg_alnum, pos, min(len(haystack), pos + len(seg))

    probe_len = min(3, len(seg)) if re.search(r"[\u4e00-\u9fff]", seg) else min(6, len(seg))
    starts = set()
    step = max(1, len(seg) // 8)
    for p in range(0, max(1, len(seg) - probe_len + 1), step):
        probe = seg[p:p + probe_len]
        pos = haystack.find(probe)
        hits = 0
        while pos != -1 and hits < 18:
            approx = max(0, pos - p - 12)
            starts.add((approx // 16) * 16)
            pos = haystack.find(probe, pos + probe_len)
            hits += 1

    if not starts and len(haystack) <= 4000:
        for pos in range(0, len(haystack), max(20, len(seg) // 2)):
            starts.add(pos)

    best_score = 0.0
    best_snippet = ""
    best_pos = -1
    best_end = -1
    for st in starts:
        tight = haystack[st:min(len(haystack), st + len(seg) + 12)]
        w2 = haystack[st:st + len(seg)]
        r1 = difflib.SequenceMatcher(None, seg, tight).ratio()
        r2 = difflib.SequenceMatcher(None, seg, w2).ratio()
        r = max(r1, r2)
        better = (r > best_score + 0.005) or (abs(r - best_score) <= 0.005 and st >= min_pos and best_pos < min_pos)
        if better:
            best_score = r
            best_snippet = tight[:120]
            best_pos = st
            best_end = min(len(haystack), st + len(seg))
            if best_score >= 0.98 and best_pos >= min_pos:
                break
    return round(best_score, 4), best_snippet, best_pos, best_end


def verify_quote_against_snapshot(quote, snapshot_text, min_score=QUOTE_GROUNDING_THRESHOLD):
    norm_snap = normalize_for_grounding(snapshot_text)
    if not norm_snap:
        return {"ok": False, "status": "NO_SNAPSHOT", "score": 0.0, "segments_checked": 0, "unmatched_segments": [], "match_pos": -1}

    whole_norm = normalize_for_grounding(quote)
    if not whole_norm:
        return {"ok": False, "status": "UNVERIFIED", "score": 0.0, "segments_checked": 0, "unmatched_segments": [{"segment": "<empty>"}], "match_pos": -1}

    has_cjk = bool(re.search(r"[\u4e00-\u9fff]", whole_norm))
    cjk_len = len(re.sub(r"\s+", "", whole_norm))
    word_cnt = len([w for w in whole_norm.split() if len(w) >= 2])
    if (has_cjk and cjk_len < QUOTE_MIN_CHARS_CJK) or ((not has_cjk) and (len(whole_norm) < QUOTE_MIN_CHARS_EN or word_cnt < 5)):
        reason = (
            "quote too short ({} < {} CJK chars)".format(cjk_len, QUOTE_MIN_CHARS_CJK)
            if has_cjk
            else "quote too short/generic ({} chars, {} words; need >= {} chars and >= 5 words)".format(len(whole_norm), word_cnt, QUOTE_MIN_CHARS_EN)
        )
        return {
            "ok": False,
            "status": "LOW_INFORMATIVENESS",
            "score": 0.0,
            "segments_checked": 0,
            "unmatched_segments": [{"segment": whole_norm[:120], "reason": reason}],
            "match_pos": -1
        }

    raw_segs = [
        normalize_for_grounding(s)
        for s in re.split(r"\s*(?:\[\s*\.{3}\s*\]|\.{3,}|…+)\s*", str(quote or ""))
    ]
    segs = [s for s in raw_segs if len(s) >= 8]
    if not segs:
        segs = [whole_norm]

    min_seg_score = 1.0
    unmatched = []
    prev_pos = -1
    prev_end = -1
    first_pos = -1
    for seg in segs:
        sc, snip, pos, end = _best_segment_match(seg, norm_snap, prev_pos if prev_pos >= 0 else 0)
        if sc < min_seg_score:
            min_seg_score = sc
        if sc < min_score:
            unmatched.append({"segment": seg[:120], "best_score": sc, "closest_excerpt": snip})
            continue
        if first_pos == -1:
            first_pos = pos
        if prev_pos >= 0 and pos >= 0:
            if pos < prev_pos:
                unmatched.append({"segment": seg[:120], "best_score": sc, "reason": "ellipsis segment appears BEFORE previous segment (order inverted)"})
                continue
            if (pos - prev_end) > QUOTE_MAX_SPLICE_SPAN:
                unmatched.append({"segment": seg[:120], "best_score": sc, "reason": "ellipsis splice gap too large ({} > {} chars)".format(pos - prev_end, QUOTE_MAX_SPLICE_SPAN)})
                continue
        prev_pos = pos
        prev_end = end

    splice_err = any("ellipsis" in str(u.get("reason", "")) for u in unmatched)
    return {
        "ok": len(unmatched) == 0,
        "status": "VERIFIED" if len(unmatched) == 0 else ("SPLICING_OUT_OF_RANGE" if splice_err else "UNVERIFIED"),
        "score": round(min_seg_score, 4),
        "segments_checked": len(segs),
        "unmatched_segments": unmatched,
        "match_pos": first_pos
    }


_METRIC_STOPWORDS = set([
    "the", "and", "for", "with", "from", "that", "this", "our", "their", "your", "are", "was", "were",
    "has", "have", "had", "not", "but", "all", "can", "per", "via", "about", "around", "over", "under",
    "than", "more", "less", "only", "also", "very", "high", "low", "new", "best", "rate", "value",
    "improves", "improved", "achieves", "achieved", "reaches", "reached", "shows", "gives", "up", "to",
    "of", "in", "on", "at", "by", "as", "is", "be", "an", "or", "vs", "etc", "max", "min", "avg"
])


def _extract_clause_keywords(clause):
    kws = set()
    low = unicodedata.normalize("NFKC", str(clause or "")).lower()
    for m in re.findall(r"[a-z][a-z0-9_-]{1,24}", low):
        if m not in _METRIC_STOPWORDS:
            kws.add(m)
    for m in re.findall(r"[\u4e00-\u9fff]{2,8}", low):
        if len(m) <= 4:
            kws.add(m)
        else:
            for i in range(0, len(m) - 1, 2):
                kws.add(m[i:i + 2])
    return list(kws)


def verify_metrics_against_snapshot(key_metrics, snapshot_text, quote_anchor_pos=-1):
    raw = str(key_metrics or "").strip()
    if not raw or re.search(r"(?:n/a|定性原文|定性结论|定性分析|qualitative)", raw, re.I):
        return {"ok": True, "status": "QUALITATIVE", "checked": 0, "matched": 0, "missing": []}

    snap_compact = unicodedata.normalize("NFKC", str(snapshot_text or "")).lower().replace(",", "")
    clauses = [c.strip() for c in re.split(r"[;；\n|]+", raw) if c.strip()] or [raw]
    tokens = []
    seen = set()
    num_re = re.compile(r"(?<![a-zA-Z0-9_.])(\d{1,3}(?:,\d{3})+|\d+\.\d+|\d+)(%?)(?![a-zA-Z0-9_])")
    for clause in clauses:
        clause_kws = _extract_clause_keywords(clause)
        for m in num_re.finditer(clause):
            num_clean = m.group(1).replace(",", "")
            pct = (m.group(2) == "%")
            try:
                val = float(num_clean)
            except Exception:
                continue
            if (not pct) and ("." not in num_clean) and (0 <= val <= 9):
                continue
            if (not pct) and ("." not in num_clean) and (1990 <= val <= 2035):
                continue
            key = (num_clean + "%") if pct else num_clean
            if key not in seen:
                seen.add(key)
                local_phrase = clause[max(0, m.start() - 36):min(len(clause), m.end() + 36)]
                local_kws = _extract_clause_keywords(local_phrase)
                tokens.append((key, num_clean, val, pct, local_kws if local_kws else clause_kws))

    if not tokens:
        return {"ok": True, "status": "QUALITATIVE", "checked": 0, "matched": 0, "missing": []}

    matched = 0
    missing = []
    for key, num_clean, val, pct, kws in tokens:
        cands = [(num_clean, False)]
        if "." in num_clean:
            tr = str(val).rstrip("0").rstrip(".")
            if tr and tr != num_clean:
                cands.append((tr, False))
        if pct:
            for prec in (4, 3):
                dec = ("{0:." + str(prec) + "f}").format(val / 100.0).rstrip("0").rstrip(".")
                if dec:
                    cands.append((dec, True))
        elif num_clean.startswith("0.") and 0 < val < 1:
            for prec in (2, 1):
                as_pct = ("{0:." + str(prec) + "f}").format(val * 100.0).rstrip("0").rstrip(".")
                if as_pct:
                    cands.append((as_pct, False))

        tok_matched = False
        for c_str, is_dec_alt in cands:
            if not c_str:
                continue
            b_re = re.compile(r"(?<![\d.])" + re.escape(c_str) + r"(?![\d])")
            for bm in b_re.finditer(snap_compact):
                idx = bm.start()
                end = bm.end()
                if pct and not is_dec_alt:
                    pct_win = snap_compact[max(0, idx - 12):min(len(snap_compact), end + 18)]
                    if not re.search(r"(%|percent|百分比|百分点)", pct_win, re.I):
                        continue
                if kws:
                    ctx_win = snap_compact[max(0, idx - 180):min(len(snap_compact), end + 180)]
                    has_kw = False
                    for kw in kws:
                        if re.match(r"^[a-z0-9_-]{1,3}$", kw):
                            if re.search(r"(?<![a-z0-9])" + re.escape(kw) + r"(?![a-z0-9])", ctx_win, re.I):
                                has_kw = True
                                break
                        elif kw in ctx_win:
                            has_kw = True
                            break
                    if not has_kw:
                        continue
                elif quote_anchor_pos >= 0 and abs(idx - quote_anchor_pos) > 500:
                    continue
                tok_matched = True
                break
            if tok_matched:
                break

        if tok_matched:
            matched += 1
        else:
            missing.append(key)

    ratio = float(matched) / float(len(tokens))
    threshold = 1.0 if len(tokens) <= 3 else 0.80
    ok = ratio >= threshold
    return {
        "ok": ok,
        "status": "VERIFIED" if ok else "UNGROUNDED_METRICS",
        "checked": len(tokens),
        "matched": matched,
        "ratio": round(ratio, 4),
        "threshold": threshold,
        "missing": missing
    }


# =========================================================================
# 4. ENGINE-COMPUTED TRUE RCS = 0.45*REL + 0.35*AUTH + 0.20*REC
# =========================================================================

HIGH_AUTH_HOSTS = {
    "arxiv.org": 8.6, "nature.com": 9.6, "science.org": 9.6, "ieee.org": 9.2,
    "ieeexplore.ieee.org": 9.2, "dl.acm.org": 9.2, "acm.org": 9.0, "openreview.net": 8.8,
    "proceedings.mlr.press": 9.0, "aclanthology.org": 9.0, "pubmed.ncbi.nlm.nih.gov": 9.2,
    "semanticscholar.org": 8.4, "doi.org": 8.8, "github.com": 8.2, "huggingface.co": 8.4,
    "ietf.org": 9.4, "datatracker.ietf.org": 9.4, "rfc-editor.org": 9.5, "w3.org": 9.3,
    "iso.org": 9.5, "3gpp.org": 9.4, "itu.int": 9.4, "nist.gov": 9.4,
    "patents.google.com": 8.8, "uspto.gov": 9.3, "epo.org": 9.3, "wipo.int": 9.3,
    "mlcommons.org": 9.0, "paperswithcode.com": 8.5, "pytorch.org": 8.8,
    "nvidia.com": 8.6, "developer.nvidia.com": 8.6, "docs.nvidia.com": 8.8,
    "openai.com": 8.6, "anthropic.com": 8.6, "deepmind.google": 8.8,
    "ai.meta.com": 8.6, "research.google": 8.8, "microsoft.com": 8.5,
    "aws.amazon.com": 8.4, "cloud.google.com": 8.4
}

LOW_TRUST_HOSTS = set([
    "csdn.net", "blog.csdn.net", "jianshu.com", "blogspot.com", "wordpress.com",
    "medium.com", "towardsdatascience.com", "cnblogs.com", "sohu.com", "163.com", "baijiahao.baidu.com"
])

TOP_VENUE_RE = re.compile(
    r"\b(CVPR|ICCV|ECCV|NeurIPS|NIPS|ICML|ICLR|ACL|EMNLP|NAACL|CoRL|RSS|ICRA|IROS|"
    r"SIGCOMM|NSDI|OSDI|SOSP|ASPLOS|ISCA|MICRO|PLDI|POPL|CCS|USENIX|KDD|WWW|SIGIR|"
    r"SIGGRAPH|Nature|Science|Cell|Lancet|IEEE|ACM|3GPP|IETF|RFC|ISO|IEC|NIST|"
    r"USPTO|EPO|WIPO|Official|Apache-2\.0|MIT|BSD)\b",
    re.I
)

_SEED_HOST_CACHE = None


def _get_seed_host_map(seed_dir):
    global _SEED_HOST_CACHE
    if _SEED_HOST_CACHE is not None:
        return _SEED_HOST_CACHE
    out = {}
    buckets = {}
    if isinstance(seed_dir, dict):
        buckets = seed_dir.get("tracks") or seed_dir.get("stages") or {}
    for trk in buckets.values():
        if not isinstance(trk, dict):
            continue
        for src in trk.get("sources", []):
            u = str(src.get("url") or src.get("domain") or "").strip()
            if not u:
                continue
            try:
                parsed = urlparse(u if re.match(r"^https?://", u, re.I) else "https://" + u)
                host = (parsed.hostname or "").lower()
                if host.startswith("www."):
                    host = host[4:]
            except Exception:
                host = ""
            if not host:
                continue
            sc = 9.0 if str(src.get("tier", "T2")).upper() == "T1" else 7.8
            if host not in out or sc > out[host]:
                out[host] = sc
    _SEED_HOST_CACHE = out
    return out


def compute_engine_rcs(stage, source, authority, date_str, time_window, rel_score, rel_reason="", seed_dir=None):
    st = str(stage or "S2").upper()
    try:
        rel = max(1.0, min(10.0, float(rel_score)))
    except Exception:
        rel = 7.5

    src_str = str(source or "").strip()
    host = ""
    if re.match(r"^https?://", src_str, re.I):
        try:
            host = (urlparse(src_str).hostname or "").lower()
            if host.startswith("www."):
                host = host[4:]
        except Exception:
            host = ""

    seed_map = _get_seed_host_map(seed_dir)
    auth = 5.6
    domain_matched_auth = False
    is_low_trust = False
    if host:
        parts = host.split(".")
        root_dom = ".".join(parts[-2:]) if len(parts) >= 2 else host
        if host in HIGH_AUTH_HOSTS:
            auth = HIGH_AUTH_HOSTS[host]
            domain_matched_auth = True
        elif host in seed_map:
            auth = seed_map[host]
            domain_matched_auth = True
        elif root_dom in HIGH_AUTH_HOSTS:
            auth = HIGH_AUTH_HOSTS[root_dom] - 0.2
            domain_matched_auth = True
        elif root_dom in seed_map:
            auth = seed_map[root_dom] - 0.2
            domain_matched_auth = True
        elif host in LOW_TRUST_HOSTS or root_dom in LOW_TRUST_HOSTS:
            auth = 6.2 if st == "S9" else 4.5
            is_low_trust = True
        elif re.search(r"\.(gov|edu|mil|int)$|\.(gov|edu|ac)\.[a-z]{2}$", host, re.I):
            auth = 8.8
            domain_matched_auth = True
        elif host.endswith(".org"):
            auth = 7.4
            domain_matched_auth = True
        else:
            auth = 6.2
    elif re.match(r"^(doi:|arxiv:|rfc\s*\d+|iso|iec|3gpp|gb/t|us\d{7,}|cn\d{7,}|ep\d{7,}|wo\d{4})", src_str, re.I):
        auth = 8.6
        domain_matched_auth = True

    auth_str = str(authority or "").strip()
    if (not domain_matched_auth) and (not is_low_trust):
        if TOP_VENUE_RE.search(auth_str):
            auth = min(7.4, auth + 0.6)
        elif len(auth_str) >= 4 and auth < 6.8:
            auth = min(7.0, auth + 0.4)
    auth = round(max(1.0, min(10.0, auth)), 2)

    now_year = datetime.utcnow().year
    start_year, end_year = now_year - 2, now_year
    tw_years = re.findall(r"(?<!\d)(19\d{2}|20\d{2})(?!\d)", str(time_window or ""))
    if len(tw_years) >= 2:
        start_year, end_year = int(tw_years[0]), int(tw_years[1])
    elif len(tw_years) == 1:
        start_year = int(tw_years[0])
        end_year = max(now_year, start_year)

    rec = 5.0
    dm = re.search(r"(?<!\d)(19\d{2}|20\d{2})(?!\d)", str(date_str or ""))
    if dm:
        y = int(dm.group(1))
        if y >= end_year:
            rec = 10.0
        elif y >= start_year:
            span = max(1, end_year - start_year)
            rec = 8.5 + 1.5 * (float(y - start_year) / float(span))
        else:
            age = start_year - y
            decay = 0.6 if st in ("S4", "S5") else 1.2
            rec = max(3.5, 8.2 - age * decay)
    rec = round(max(1.0, min(10.0, rec)), 2)

    score = round(0.45 * rel + 0.35 * auth + 0.20 * rec, 2)
    return {
        "score": score,
        "breakdown": {
            "rel": round(rel, 2),
            "auth": auth,
            "rec": rec,
            "weights": {"rel": 0.45, "auth": 0.35, "rec": 0.20},
            "rel_reason": str(rel_reason or "").strip()
        }
    }


# =========================================================================
# 5. HARDENED P0 CONTENT-AWARE PRIVACY FINGERPRINTS & SECRET DETECTION
# =========================================================================

CODE_SCAN_EXTS = set([
    ".py", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".go", ".rs", ".java",
    ".c", ".cc", ".cpp", ".h", ".hpp", ".cs", ".rb", ".php", ".sh",
    ".yaml", ".yml", ".json", ".toml", ".ini", ".cfg", ".conf", ".env", ".md"
])

COMMON_STOP_IDS = set([
    "function", "return", "import", "export", "default", "module", "exports", "require",
    "config", "configuration", "settings", "options", "params", "parameters", "arguments",
    "string", "number", "boolean", "object", "array", "buffer", "stream", "promise",
    "request", "response", "headers", "status", "payload", "message", "error", "warning",
    "readme", "license", "makefile", "architecture", "design", "index", "zresearch"
])

SECRET_PATTERNS = [
    ("AWS_ACCESS_KEY", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("OPENAI_OR_API_SK", re.compile(r"\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b")),
    ("GITHUB_TOKEN", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b")),
    ("GITLAB_TOKEN", re.compile(r"\bglpat-[A-Za-z0-9_-]{20,}\b")),
    ("PRIVATE_KEY_HEADER", re.compile(r"BEGIN\s+(?:RSA|EC|OPENSSH|PGP)?\s*PRIVATE\s+KEY", re.I)),
    ("INTERNAL_DOMAIN", re.compile(r"\b[a-z0-9-]{2,}\.(?:intra|internal|corp|lan|localdomain)\b", re.I)),
    ("PRIVATE_IPV4", re.compile(r"\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})\b"))
]


PUBLIC_ENV_AND_TECH_ALLOWLIST = set([
    "cuda_visible_devices", "cuda_launch_blocking", "ld_library_path", "dyld_library_path",
    "pythonpath", "pythonhome", "pythonunbuffered", "node_env", "node_options",
    "http_proxy", "https_proxy", "no_proxy", "all_proxy", "ssl_cert_file",
    "hf_token", "hf_home", "hf_endpoint", "transformers_cache", "torch_home",
    "openai_api_key", "anthropic_api_key", "gemini_api_key", "aws_access_key_id",
    "aws_secret_access_key", "aws_default_region", "omp_num_threads", "mkl_num_threads",
    "nccl_debug", "nccl_ib_disable", "nccl_p2p_disable", "tokenizers_parallelism",
    "max_workers", "default_timeout", "log_level", "debug_mode",
    "pytorch", "tensorflow", "numpy", "scipy", "fastapi", "javascript", "typescript",
    "github", "gitlab", "huggingface", "openai", "anthropic", "deepseek", "langchain",
    "langgraph", "llamaindex", "isaaclab", "isaacsim", "mujoco", "pybullet", "open3d",
    "trimesh", "opencv", "matplotlib", "dataframe", "ndarray", "pathlib", "datetime",
    "typeerror", "valueerror", "runtimeerror", "keyerror", "indexerror", "oserror",
    "attributeerror", "importerror", "filenotfounderror", "notimplementederror",
    "jsondecodeerror", "assertionerror", "syntaxerror", "referenceerror",
    "markdown", "readme", "changelog", "dockerfile", "makefile", "pyproject", "zresearch"
])


def extract_content_privacy_tokens(ws_abs, files, existing_tokens=None):
    counts = {}

    def bump(tok, weight=1):
        clean = str(tok or "").strip()
        low = clean.lower()
        if len(clean) < 5 or len(clean) > 48:
            return
        if low in COMMON_STOP_IDS or low in PUBLIC_ENV_AND_TECH_ALLOWLIST:
            return
        if low in counts:
            counts[low]["count"] += weight
        else:
            counts[low] = {"canonical": clean, "count": weight}

    for tok in (existing_tokens or []):
        bump(tok, 3)

    scanned = 0
    for f in files:
        if scanned >= 40:
            break
        rel = f.get("path", "")
        ext = os.path.splitext(rel)[1].lower()
        if ext not in CODE_SCAN_EXTS or int(f.get("bytes", 0)) > 256 * 1024:
            continue
        full = os.path.join(ws_abs, rel)
        try:
            with open(full, "r", encoding="utf-8", errors="replace") as fh:
                text = fh.read(32768)
        except Exception:
            continue
        scanned += 1

        base_low = os.path.basename(rel).lower()
        if base_low.startswith("readme"):
            for hm in re.findall(r"^#{1,2}\s+([^\r\n]+)", text, re.M)[:4]:
                for w in re.findall(r"\b(?:[A-Z][a-z]+[A-Z][A-Za-z0-9]+|[A-Z][a-z]{2,}\d+[A-Za-z0-9]*)\b", hm):
                    bump(w, 3)
        elif base_low == "package.json":
            nm = re.search(r'"name"\s*:\s*"(@?[a-zA-Z0-9._/-]{5,48})"', text)
            if nm:
                bump(re.sub(r"^@[^/]+/", "", nm.group(1)), 3)
        elif base_low == "pyproject.toml":
            nm = re.search(r'^\s*name\s*=\s*["\']([a-zA-Z0-9._-]{5,48})["\']', text, re.M)
            if nm:
                bump(nm.group(1), 3)

        for m in re.findall(r"\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+){1,}\b", text):
            if 9 <= len(m) <= 48:
                parts = [p for p in m.split("_") if p]
                if len(parts) >= 3 or re.search(r"\d", m) or re.match(r"^[A-Z][A-Z0-9_]{8,}$", m):
                    bump(m, 1)

        for m in re.findall(r"\b[A-Z][a-z]+[A-Z][A-Za-z0-9]{1,}\b", text):
            if 6 <= len(m) <= 48:
                bump(m, 1)

        for m in re.findall(r"\b[A-Z][a-z]{2,}\d+[A-Za-z0-9]*\b", text):
            if 5 <= len(m) <= 32:
                bump(m, 1)

        for m in re.findall(r"\b[a-z0-9.-]{4,}\.(?:intra|internal|corp|localdomain)\b", text, re.I):
            bump(m.lower(), 5)

    ranked = [
        v for v in counts.values()
        if v["count"] >= 2 or ("_" in v["canonical"] and len(v["canonical"]) >= 12)
    ]
    ranked.sort(key=lambda v: (-v["count"], -len(v["canonical"]), v["canonical"]))
    return [v["canonical"] for v in ranked[:80]]


def check_privacy_leak(text, watch_tokens=None):
    raw = str(text or "")
    low = raw.lower()
    hits = []
    for tok in (watch_tokens or []):
        t = str(tok or "").strip().lower()
        if len(t) < 5:
            continue
        if len(t) <= 7:
            matched = bool(re.search(r"(?<![a-z0-9_])" + re.escape(t) + r"(?![a-z0-9_])", low))
        else:
            matched = t in low
        if matched and tok not in hits:
            hits.append(tok)
    for name, pat in SECRET_PATTERNS:
        if pat.search(raw):
            tag = "[SECRET:{}]".format(name)
            if tag not in hits:
                hits.append(tag)
    return hits


# =========================================================================
# 6. SHARED CITATION & HEADING PATTERNS + SENTENCE-LEVEL C_COV / CLAIM AUDIT
# =========================================================================

PART2_HEADING_BODY_RE = re.compile(
    r"Part\s*(?:II|2)\b|项目演进|项目调整建议|项目改造建议|本地项目对标|本地项目诊断|Project\s+Advisory",
    re.I
)
PART2_HEADING_LINE_RE = re.compile(
    r"^#{1,2}\s+.*(?:Part\s*(?:II|2)\b|项目演进|项目调整建议|项目改造建议|本地项目对标|本地项目诊断|Project\s+Advisory)",
    re.M | re.I
)
_MULTI_BRACKET_CITE_RE = re.compile(
    r"\[((?:S\d+-\d+|S\*-\d+|XD-\d+)(?:\s*[,;、]\s*(?:S\d+-\d+|S\*-\d+|XD-\d+))*)\]"
)


def extract_bracket_citations(text):
    """Extract all evidence / cross-domain IDs from single [S2-001] or multi-ID [S2-001, S2-002; XD-001] brackets."""
    ids = []
    for m in _MULTI_BRACKET_CITE_RE.finditer(str(text or "")):
        for p in re.split(r"\s*[,;、]\s*", m.group(1)):
            if p:
                ids.append(p)
    return ids


def split_substantive_sentences(md_text):
    units = []
    in_code = False
    for raw in str(md_text or "").splitlines():
        line = raw.strip()
        if line.startswith("```"):
            in_code = not in_code
            continue
        if in_code or not line:
            continue
        if line.startswith("#") or line.startswith("---") or line.startswith("<!--") or line.startswith(">"):
            continue
        if re.match(r"^\|?[\s:-]+\|[\s|:-]+$", line):
            continue
        if line.startswith("|") and line.endswith("|"):
            if re.search(r"\|\s*(?:ID|编号|阶段|维度|技术路线|代表方案|典型应用场景|追查编号)\s*\|", line, re.I):
                continue
            if len(line) >= 28:
                units.append(line)
            continue

        cleaned = re.sub(r"^\d+\.\s+", "", re.sub(r"^[-*+]\s+", "", line))
        # Avoid zero-width split FutureWarning in Python 3.6
        marked = re.sub(r"([。！？!?])\s*", r"\1\n", cleaned)
        marked = re.sub(r"(?<=[a-zA-Z0-9\]\)])\. (?=[A-Z\u4e00-\u9fff\[`*])", ".\n", marked)
        parts = [s.strip() for s in marked.split("\n") if len(s.strip()) >= 24]
        if parts:
            units.extend(parts)
        elif len(cleaned) >= 28:
            units.append(cleaned)
    return units


def compute_sentence_citation_coverage(md_text, valid_ids, valid_xd_ids=None):
    valid_xd = valid_xd_ids or set()
    sentences = split_substantive_sentences(md_text)
    cited = 0
    for s in sentences:
        ids = extract_bracket_citations(s)
        if any((cid in valid_ids or cid in valid_xd) for cid in ids):
            cited += 1
    ratio = (float(cited) / float(len(sentences))) if sentences else 0.0
    return ratio, cited, len(sentences)


def _tokenize_bm25(text):
    low = unicodedata.normalize("NFKC", str(text or "")).lower()
    toks = [w for w in re.findall(r"[a-z0-9]+(?:\.[a-z0-9]+)?", low) if len(w) >= 2]
    for run in re.findall(r"[\u4e00-\u9fff]{2,}", low):
        for i in range(len(run) - 1):
            toks.append(run[i:i + 2])
    return toks


def extract_top_snapshot_passages(snapshot_text, query_text, top_k=3, chunk_chars=360):
    """Zero-dependency BM25 retriever extracting top-K raw snapshot passages for claim verification."""
    raw = str(snapshot_text or "").strip()
    if not raw:
        return []
    paras = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\r?\n\s*\r?\n+", raw)]
    paras = [p for p in paras if len(p) >= 24] or [re.sub(r"\s+", " ", raw).strip()]
    chunks = []
    for p in paras:
        if len(p) <= chunk_chars + 80:
            chunks.append(p)
        else:
            step = max(120, int(chunk_chars * 0.75))
            for i in range(0, len(p), step):
                if len(chunks) >= 180:
                    break
                sl = p[i:i + chunk_chars].strip()
                if len(sl) >= 24:
                    chunks.append(sl)
    if len(chunks) <= top_k:
        return chunks

    q_terms = list(dict.fromkeys(_tokenize_bm25(query_text)))
    if not q_terms:
        return chunks[:top_k]

    docs = []
    for c in chunks:
        toks = _tokenize_bm25(c)
        tf = {}
        for w in toks:
            tf[w] = tf.get(w, 0) + 1
        docs.append((c, max(1, len(toks)), tf))
    n_docs = len(docs)
    avg_len = sum(d[1] for d in docs) / float(n_docs)
    df = {}
    for qt in q_terms:
        df[qt] = sum(1 for d in docs if qt in d[2])

    k1, b = 1.5, 0.75
    scored = []
    for idx, (txt, dlen, tf) in enumerate(docs):
        sc = 0.0
        for qt in q_terms:
            f = tf.get(qt, 0)
            if f == 0:
                continue
            idf = math.log(1.0 + (n_docs - df[qt] + 0.5) / (df[qt] + 0.5))
            sc += idf * ((f * (k1 + 1.0)) / (f + k1 * (1.0 - b + b * (dlen / avg_len))))
        scored.append((sc, -idx, txt))
    scored.sort(reverse=True)
    return [x[2] for x in scored[:top_k]]


def extract_cited_claims_for_audit(part1_text, evidence, xdom_cards=None, max_claims=25, snapshot_loader=None):
    ev_by_id = dict((e["id"], e) for e in (evidence or []))
    xd_by_id = dict((x["id"], x) for x in (xdom_cards or []))
    sentences = split_substantive_sentences(part1_text)
    report_sha = sha256_hex(str(part1_text or "").encode("utf-8"))

    raw_claims = []
    for s in sentences:
        seen_ids = []
        for cid in extract_bracket_citations(s):
            if (cid in ev_by_id or cid in xd_by_id) and cid not in seen_ids:
                seen_ids.append(cid)
        if not seen_ids:
            continue
        raw_claims.append({
            "claim_text": s,
            "cited_ids": seen_ids,
            "has_numbers": bool(re.search(r"\d+(?:\.\d+)?%?", s))
        })

    selected = raw_claims
    if len(raw_claims) > max_claims:
        rng_num = random.Random(int(report_sha[:8], 16))
        rng_prose = random.Random(int(report_sha[8:16], 16))
        num_c = [c for c in raw_claims if c["has_numbers"]]
        prose_c = [c for c in raw_claims if not c["has_numbers"]]
        rng_num.shuffle(num_c)
        rng_prose.shuffle(prose_c)
        cap_num = min(len(num_c), int((max_claims * 7 + 9) // 10))
        selected = (num_c[:cap_num] + prose_c)[:max_claims]

    snap_cache = {}

    def _load_snap(sha):
        if not sha or snapshot_loader is None:
            return ""
        if sha not in snap_cache:
            try:
                so = snapshot_loader(sha)
                snap_cache[sha] = str(so.get("content", "")) if (so and so.get("integrity_ok")) else ""
            except Exception:
                snap_cache[sha] = ""
        return snap_cache[sha]

    claims = []
    for idx, c in enumerate(selected, 1):
        cited_cards = []
        for cid in c["cited_ids"]:
            if cid in ev_by_id:
                e = ev_by_id[cid]
                stxt = _load_snap(e.get("snapshot_sha256", ""))
                passages = extract_top_snapshot_passages(stxt, c["claim_text"], top_k=3) if stxt else []
                cited_cards.append({
                    "id": e["id"],
                    "title": e.get("title", ""),
                    "quote": e.get("quote", ""),
                    "snapshot_provenance": e.get("snapshot_provenance", "none"),
                    "quote_grounded": (e.get("quote_grounding") or {}).get("status", "NO_SNAPSHOT"),
                    "evidence_passages": passages
                })
            else:
                xd = xd_by_id[cid]
                stxt = _load_snap(xd.get("snapshot_sha256", ""))
                passages = extract_top_snapshot_passages(stxt, c["claim_text"], top_k=3) if stxt else []
                cited_cards.append({
                    "id": xd["id"],
                    "title": xd.get("mechanism_title", ""),
                    "quote": xd.get("quote", ""),
                    "snapshot_provenance": xd.get("snapshot_provenance", "none"),
                    "quote_grounded": (xd.get("quote_grounding") or {}).get("status", "NO_SNAPSHOT"),
                    "evidence_passages": passages
                })
        claims.append({
            "claim_id": "CLM-{:03d}".format(idx),
            "claim_text": c["claim_text"],
            "cited_ids": c["cited_ids"],
            "cited_cards": cited_cards,
            "has_numbers": c["has_numbers"]
        })
    return claims
