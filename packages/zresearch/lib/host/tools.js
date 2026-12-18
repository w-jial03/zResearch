/**
 * Native DeepSeek Harness Tool Suite for zresearch (ZR-WF-001 v1.4).
 *
 * Registers 15 crisp, schema-validated tools on `ctx.tools`:
 *   1. zr_preflight        - Read-only workspace scan & 6-setting confirmation checklist
 *   2. zr_init             - Create run_dir, persist research.brief.md + state.json
 *   3. zr_stage_guide      - Get stage budget, anchors & 466-seed top recommendations
 *   4. zr_web_capture      - Fetch URL via ctx.web (with P0 URL leak block + URL cache reuse), save SHA-256 snapshot & section index
 *   5. zr_log_query        - M2 batch P0 privacy leak guard (content-aware fingerprints + secrets regexes)
 *   6. zr_add_evidence     - Single/batch D1 ingestion (engine-computed RCS, Quote Grounding, snapshot-bound DEEP + metric check)
 *   7. zr_log_gap          - Transparently log stage gap
 *   8. zr_inspect_local    - M2 read-only workspace inventory & line-numbered reader
 *   9. zr_add_local_fact   - M2 path + line-bounds-verified D2 fact registration
 *  10. zr_add_cross_finding- M2 bidirectional X1 = D1 ⊗ D2 registration
 *  11. zr_export_context   - Export synthesis_context.md (DEEP checklist + normalized Cross-Stage Anchor Overlap Map)
 *  12. zr_verify           - Run V1 verification gates (Q_GRD, C_COV sentence-level, CITE_PREC, Q_k, D_k, D_UTIL, P_VAL, P0) & SHA-256 seal
 *  13. zr_log_critique     - DEEP R1 Critic Follow-Up targets & resolution verdicts
 *  14. zr_add_cross_domain - DEEP opt-in XDOM cross-domain analogical transfer cards ([XD-###])
 *  15. zr_audit_claims     - Independent Claim-Level Citation Precision audit (extract cited claims & grade SUPPORTED/PARTIAL/UNSUPPORTED)
 */

import {
  addCrossDomainTransfers,
  addCrossFindings,
  addEvidenceItems,
  addLocalFacts,
  appendRunTrace,
  auditClaims,
  checkRunPrivacy,
  exportSynthesisContext,
  getRunDetail,
  getStageGuide,
  initRun,
  inspectLocalWorkspace,
  logCritiqueItems,
  logQueries,
  logStageGap,
  preflightWorkspace,
  verifyRun
} from "../engine/engine.js";
import { findSnapshotByUrl, readSnapshot, storeSnapshot } from "../engine/store.js";

function htmlToReadableText(raw) {
  let s = String(raw || "");
  s = s.replace(/<script[\s\S]*?<\/script>/gi, " ");
  s = s.replace(/<style[\s\S]*?<\/style>/gi, " ");
  s = s.replace(/<nav[\s\S]*?<\/nav>/gi, " ");
  s = s.replace(/<footer[\s\S]*?<\/footer>/gi, " ");
  s = s.replace(/<(h[1-6]|p|div|section|article|li|tr|br|blockquote)[^>]*>/gi, "\n");
  s = s.replace(/<[^>]+>/g, " ");
  s = s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const lines = s.split(/\r?\n/).map((ln) => ln.replace(/\s+/g, " ").trim()).filter(Boolean);
  return lines.join("\n");
}

function indexDocumentSections(text) {
  const lines = String(text || "").split(/\r?\n/);
  const sections = [];
  const pat = /^(Abstract|Introduction|Related Work|Method|Methodology|Architecture|Implementation|Experiments?|Evaluation|Results|Ablation|Discussion|Limitations?|Conclusion|References|Appendix|Claim\s+1|Table\s+\d+|TABLE\s+[IVX\d]+|\d+(\.\d+)?[\s\.]+[A-Z\u4e00-\u9fff]|CHAPTER\s+\d+)/i;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i].trim();
    if (ln.length > 2 && ln.length <= 140 && pat.test(ln)) {
      sections.push({ line: i + 1, heading: ln.slice(0, 100) });
      if (sections.length >= 45) break;
    }
  }
  return { total_lines: lines.length, sections };
}

function makeTool({ name, description, parameters, outputSchema, render, execute, presentTitle }) {
  return {
    name,
    description,
    parameters,
    output: {
      schema: outputSchema,
      render
    },
    execute,
    presentCall: (args) => ({
      card: "generic",
      title: typeof presentTitle === "function" ? presentTitle(args) : presentTitle,
      kind: "other",
      rawInput: args
    })
  };
}

export function registerZResearchTools(ctx) {
  const disposers = [];
  const reg = (toolDef) => {
    disposers.push(ctx.tools.register(toolDef));
  };

  // 1. zr_preflight
  reg(makeTool({
    name: "zr_preflight",
    description: "Run strict read-only zResearch pre-flight check (Step 0). Detects M1/M2 workspace mode, infers domain weights & 3-wave schedule, and prints the 6-core-setting confirmation checklist without modifying disk.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["workspace", "topic"],
      properties: {
        workspace: { type: "string", description: "Absolute path to user workspace directory (may be empty for M1 or non-empty for M2)." },
        topic: { type: "string", description: "Research topic." },
        objective: { type: "string", description: "Optional core objective & focus questions (auto-derived if omitted)." },
        stages: { type: "string", description: "Optional comma-separated stage codes, e.g. 'S1,S2,S3,S4,S5'." },
        weights: { type: "string", description: "Optional 3-tier weight overrides, e.g. 'S2:CORE,S3:CORE,S5:SCAN'." },
        weight_profile: { type: "string", enum: ["auto", "algorithm_model", "engineering_system", "standard_industry", "product_market", "balanced", "custom"], description: "Weight template (default: auto)." },
        depth: { type: "string", enum: ["quick", "standard", "deep"], description: "Research depth (default: standard; deep enables automatic R1 critic follow-up)." },
        cross_domain: { type: "boolean", description: "Optional (DEEP depth only): enable cross-domain analogical transfer (XDOM)." },
        cross_domain_hints: { type: "string", description: "Optional comma-separated adjacent domains when cross_domain=true (leave empty for automatic bottleneck-based inference)." },
        max_workers: { type: "integer", description: "Max concurrent subagents per wave (1..8, default: 4)." },
        time_window: { type: "string", description: "Time window, e.g. '2024-2026'." }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["mode", "depth", "weight_profile", "checklist_text"],
      properties: {
        mode: { type: "string" },
        workspace_exists: { type: "boolean" },
        file_count: { type: "integer" },
        depth: { type: "string" },
        weight_profile: { type: "string" },
        active_stages: { type: "array", items: { type: "string" } },
        checklist_text: { type: "string" }
      }
    },
    presentTitle: (a) => `zResearch Pre-Flight · ${a.topic}`,
    render: (_a, v) => [{ type: "text", text: v.checklist_text }],
    async execute(args) {
      const pf = preflightWorkspace(args);
      return {
        mode: pf.mode,
        workspace_exists: pf.workspace_exists,
        file_count: pf.file_count,
        depth: pf.depth,
        weight_profile: pf.weight_profile,
        active_stages: pf.active_stages,
        checklist_text: pf.checklist_text
      };
    }
  }));

  // 2. zr_init
  reg(makeTool({
    name: "zr_init",
    description: "Initialize a zResearch run after user confirmation. Creates <workspace>/.zresearch/run_<id>/, persists research.brief.md & state.json, and returns run_dir, W_MODE, quotas, and 3-wave plan.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["workspace", "topic"],
      properties: {
        workspace: { type: "string", description: "Absolute workspace path." },
        topic: { type: "string", description: "Confirmed research topic." },
        objective: { type: "string", description: "Optional confirmed objective & focus questions." },
        stages: { type: "string", description: "Confirmed comma-separated stages (default: S1,S2,S3,S4,S5)." },
        weights: { type: "string", description: "Optional 3-tier overrides, e.g. 'S2:CORE,S3:CORE,S5:SCAN'." },
        weight_profile: { type: "string", enum: ["auto", "algorithm_model", "engineering_system", "standard_industry", "product_market", "balanced", "custom"] },
        depth: { type: "string", enum: ["quick", "standard", "deep"] },
        cross_domain: { type: "boolean", description: "Optional (DEEP depth only): enable cross-domain analogical transfer (XDOM)." },
        cross_domain_hints: { type: "string", description: "Optional comma-separated adjacent domains when cross_domain=true." },
        max_workers: { type: "integer" },
        time_window: { type: "string" },
        exclusions: { type: "string", description: "Optional comma-separated exclusions." }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["run_id", "run_dir", "outputs_dir", "mode", "depth", "weight_profile", "summary"],
      properties: {
        run_id: { type: "string" },
        run_dir: { type: "string" },
        outputs_dir: { type: "string" },
        mode: { type: "string" },
        depth: { type: "string" },
        weight_profile: { type: "string" },
        summary: { type: "string" }
      }
    },
    presentTitle: (a) => `Initialize zResearch · ${a.topic}`,
    render: (_a, v) => [{ type: "text", text: v.summary }],
    async execute(args) {
      const st = initRun(args);
      const waveStr = `Wave1 CORE [${st.waves.CORE.join(",") || "-"}]${st.mode === "M2" ? " ∥ D2" : ""} → Wave2 SUPPORT [${st.waves.SUPPORT.join(",") || "-"}] → Wave3 SCAN [${st.waves.SCAN.join(",") || "-"}]`;
      const summary = [
        `[OK] zResearch run initialized: ${st.run_id}`,
        `RUN_DIR      : ${st.run_dir}`,
        `OUTPUTS_DIR  : ${st.outputs_dir}`,
        `W_MODE       : ${st.mode} (${st.local_file_count} local files)`,
        `DEPTH/PROFILE: ${st.depth} / ${st.weight_profile} (max_workers=${st.max_workers})`,
        `WAVES        : ${waveStr}`,
        ...st.active_stages.map((s) => {
          const w = st.stage_weights[s];
          return `  - ${s}: ${w.tier} (w=${w.weight}, ${Math.round(w.share * 100)}%) | Q_k>=${w.quota}, D_k>=${w.deep_quota}`;
        })
      ].join("\n");
      return {
        run_id: st.run_id,
        run_dir: st.run_dir,
        outputs_dir: st.outputs_dir,
        mode: st.mode,
        depth: st.depth,
        weight_profile: st.weight_profile,
        summary
      };
    }
  }));

  // 3. zr_stage_guide
  reg(makeTool({
    name: "zr_stage_guide",
    description: "Get effort budget (Q_k / D_k), deep-read rubric, accumulated anchors A_{k-1}, and top topic-matched authoritative seed URLs (from the 466-URL multi-domain registry) for a specific stage S1..S9.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir", "stage"],
      properties: {
        run_dir: { type: "string", description: "Run directory returned by zr_init." },
        stage: { type: "string", description: "Stage code: S1..S9 or S*." }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["stage", "tier", "quota", "deep_quota", "guide_text"],
      properties: {
        stage: { type: "string" },
        tier: { type: "string" },
        quota: { type: "integer" },
        deep_quota: { type: "integer" },
        guide_text: { type: "string" }
      }
    },
    presentTitle: (a) => `Stage Guide · ${a.stage}`,
    render: (_a, v) => [{ type: "text", text: v.guide_text }],
    async execute(args) {
      const g = getStageGuide(args.run_dir, args.stage);
      const seedLines = g.recommended_seeds.map((s) => `  - [${s.tier || "T2"}] ${s.name} — ${s.url}${s.note ? ` (${s.note})` : ""}`);
      const guideText = [
        `=== STAGE GUIDE: ${g.stage} · ${g.name} ===`,
        `PRIORITY / BUDGET : ${g.tier} (w=${g.weight}, ${Math.round(g.share * 100)}%) | Quota Q_k >= ${g.quota} | Deep-Read D_k >= ${g.deep_quota}`,
        `TOPIC / OBJECTIVE : ${g.topic} | ${g.objective}`,
        `TIME WINDOW       : ${g.time_window || "不限"}`,
        `ANCHORS A_{k-1}   : ${g.accumulated_anchors.join(", ") || "(none yet)"}`,
        `AUTHORITY RUBRIC  : ${g.authority_rubric}`,
        `DEEP-READ GUIDE   : ${g.deep_read_guide}`,
        `SOURCE POLICY     : Seeds below are starting hints, NOT a whitelist — actively discover high-authority primary/official sources beyond this list, and filter EVERY candidate (in-list or newly discovered) strictly by RCS (REL + AUTH + REC >= 5.0).`,
        `CURATED SEEDS (${g.recommended_seeds.length} matched starting hints):`,
        ...seedLines
      ].join("\n");
      return { stage: g.stage, tier: g.tier, quota: g.quota, deep_quota: g.deep_quota, guide_text: guideText };
    }
  }));

  // 4. zr_web_capture (reuses ctx.web when mounted, persists content-addressed SHA-256 snapshot + section index!)
  reg(makeTool({
    name: "zr_web_capture",
    description: "Fetch a full source URL (reusing DSH ctx.web.fetch when available, with HTTP fallback), store an immutable content-addressed SHA-256 snapshot in <run_dir>/snapshots/, index all section headings (Method/Experiments/Limitations/Tables), and return the requested line slice. Can also read another slice of an already-captured snapshot via snapshot_sha256 without re-fetching.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir"],
      properties: {
        run_dir: { type: "string", description: "Run directory." },
        url: { type: "string", description: "Full URL to fetch and snapshot (required unless snapshot_sha256 is provided)." },
        snapshot_sha256: { type: "string", description: "Optional existing 64-hex snapshot digest to read a specific line slice without re-fetching." },
        start_line: { type: "integer", description: "1-based start line to return (default: 1)." },
        end_line: { type: "integer", description: "1-based end line to return (default: 180; capped at 260 lines per call)." },
        title: { type: "string", description: "Optional source title label." }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["ok", "snapshot_sha256", "total_lines", "bytes", "text"],
      properties: {
        ok: { type: "boolean" },
        url: { type: "string" },
        status_code: { type: "integer" },
        snapshot_sha256: { type: "string" },
        total_lines: { type: "integer" },
        bytes: { type: "integer" },
        section_index: { type: "string" },
        text: { type: "string" }
      }
    },
    presentTitle: (a) => a.snapshot_sha256 ? `Read Snapshot · ${a.snapshot_sha256.slice(0, 10)}` : `Capture & Snapshot · ${a.url || ""}`,
    render: (_a, v) => [{
      type: "text",
      text: v.ok
        ? `[SNAPSHOT sha256=${v.snapshot_sha256} | status=${v.status_code} | ${v.total_lines} lines / ${v.bytes}B]\n${v.section_index ? `SECTIONS:\n${v.section_index}\n\n` : ""}${v.text}`
        : `[CAPTURE FAILED status=${v.status_code}] ${v.text}`
    }],
    async execute(args, exec) {
      let cleanText = "";
      let snapSha = String(args.snapshot_sha256 || "").trim().toLowerCase();
      let finalUrl = String(args.url || "").trim();
      let statusCode = 200;
      let reusedCache = false;

      if (snapSha) {
        const existing = readSnapshot(args.run_dir, snapSha);
        if (!existing) throw new Error(`Snapshot not found: ${snapSha}`);
        cleanText = existing.content;
        finalUrl = existing.meta.url || finalUrl;
        statusCode = existing.meta.status_code || 200;
        reusedCache = true;
      } else {
        if (!finalUrl || !/^https?:\/\//i.test(finalUrl)) {
          throw new Error("zr_web_capture requires a valid http(s) url or snapshot_sha256.");
        }
        // Hardened P0 Privacy Wall: block outbound URLs leaking local tokens, secrets, or internal hosts in M2 mode
        const urlPriv = checkRunPrivacy(args.run_dir, finalUrl);
        if (!urlPriv.privacy_ok) {
          appendRunTrace(args.run_dir, "WEB_CAPTURE_BLOCKED", {
            url: finalUrl,
            leaked_tokens: urlPriv.leaked_tokens
          });
          return {
            ok: false,
            url: finalUrl,
            status_code: 403,
            snapshot_sha256: "",
            total_lines: 0,
            bytes: 0,
            section_index: "",
            text: `[P0 PRIVACY BLOCKED] Outbound URL contains local private token(s)/secret(s): ${urlPriv.leaked_tokens.join(", ")}. Fetch aborted — sanitize URL before retrying.`
          };
        }
        // Reuse existing intact 2xx snapshot for the exact same URL within this run_dir
        const cachedByUrl = findSnapshotByUrl(args.run_dir, finalUrl);
        if (cachedByUrl) {
          cleanText = cachedByUrl.content;
          snapSha = cachedByUrl.meta.sha256;
          finalUrl = cachedByUrl.meta.url || finalUrl;
          statusCode = cachedByUrl.meta.status_code || 200;
          reusedCache = true;
        } else {
          const webSvc = typeof ctx.get === "function" ? ctx.get("web") : ctx.web;
          let rawBody = "";
          let isHtml = true;

          if (webSvc && typeof webSvc.fetch === "function") {
            const res = await webSvc.fetch({ url: finalUrl }, exec?.signal);
            statusCode = Number(res.statusCode || 200);
            finalUrl = res.url || finalUrl;
            rawBody = res.body?.content || "";
            isHtml = res.body?.kind === "html";
          } else {
            const resp = await fetch(finalUrl, {
              headers: { "User-Agent": "Mozilla/5.0 (compatible; zresearch/1.4)" },
              signal: exec?.signal
            });
            statusCode = resp.status;
            finalUrl = resp.url || finalUrl;
            const ct = resp.headers.get("content-type") || "";
            isHtml = ct.includes("html") || ct === "";
            rawBody = await resp.text();
          }

          if (statusCode >= 400) {
            appendRunTrace(args.run_dir, "WEB_CAPTURE", {
              url: finalUrl,
              status_code: statusCode,
              ok: false
            });
            return {
              ok: false,
              url: finalUrl,
              status_code: statusCode,
              snapshot_sha256: "",
              total_lines: 0,
              bytes: 0,
              section_index: "",
              text: `HTTP ${statusCode} when fetching ${finalUrl}. If paywalled or anti-bot blocked, omit the 3 deep slots and record --degraded_reason in zr_add_evidence.`
            };
          }
          cleanText = isHtml ? htmlToReadableText(rawBody) : rawBody;
          const snap = storeSnapshot(args.run_dir, {
            url: finalUrl,
            text: cleanText,
            contentType: isHtml ? "text/html->text/plain" : "text/plain",
            statusCode,
            title: args.title || "",
            provenance: "engine_fetch"
          });
          snapSha = snap.sha256;
        }
      }

      const { total_lines, sections } = indexDocumentSections(cleanText);
      appendRunTrace(args.run_dir, "WEB_CAPTURE", {
        url: finalUrl,
        title: args.title || "",
        status_code: statusCode,
        ok: true,
        snapshot_sha256: snapSha,
        total_lines,
        cached: reusedCache
      });
      const lines = cleanText.split(/\r?\n/);
      const s = Math.max(1, Number(args.start_line) || 1);
      const e = Math.min(lines.length, Math.max(s, Math.min(s + 259, Number(args.end_line) || (s + 179))));
      const sliced = lines.slice(s - 1, e).map((ln, idx) => `${s + idx}: ${ln}`).join("\n");
      const secText = sections.map((sec) => `  L${sec.line}: ${sec.heading}`).join("\n");

      return {
        ok: true,
        url: finalUrl,
        status_code: statusCode,
        snapshot_sha256: snapSha,
        total_lines,
        bytes: Buffer.byteLength(cleanText, "utf8"),
        section_index: secText,
        text: sliced.slice(0, 38000)
      };
    }
  }));

  // 5. zr_log_query
  reg(makeTool({
    name: "zr_log_query",
    description: "M2 ONLY: Batch-check planned public search queries against the P0 privacy wall (local filenames/private tokens). Skip in M1 mode.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir", "stage", "queries"],
      properties: {
        run_dir: { type: "string" },
        stage: { type: "string" },
        queries: { type: "array", items: { type: "string" }, description: "Planned public search queries for this stage." }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["privacy_ok", "checked", "summary"],
      properties: {
        privacy_ok: { type: "boolean" },
        checked: { type: "integer" },
        summary: { type: "string" }
      }
    },
    presentTitle: (a) => `Privacy Check (P0) · ${a.stage}`,
    render: (_a, v) => [{ type: "text", text: v.summary }],
    async execute(args) {
      const res = logQueries(args.run_dir, args.stage, args.queries);
      const summary = res.privacy_ok
        ? `[P0 OK] Checked ${res.checked} queries for ${res.stage}: 0 privacy leaks.`
        : `[P0 BLOCKED] Detected local private token(s)/secret(s) in queries: ${JSON.stringify(res.privacy_warnings)}. DO NOT search until sanitized and re-checked with zr_log_query!`;
      return { privacy_ok: res.privacy_ok, checked: res.checked, summary };
    }
  }));

  // 6. zr_add_evidence (single or batch, engine-computed RCS + Quote Grounding + snapshot-bound DEEP!)
  const evItemSchema = {
    type: "object",
    additionalProperties: false,
    required: ["stage", "title", "source", "quote"],
    properties: {
      stage: { type: "string", description: "S1..S9 or S*." },
      title: { type: "string" },
      source: { type: "string", description: "URL, DOI, Repo, or Spec ID." },
      date: { type: "string", description: "YYYY-MM or YYYY (used by engine to compute REC)." },
      authority: { type: "string", description: "Venue, org, or authority signal (used by engine to compute AUTH)." },
      rel_score: { type: "number", description: "Relevance score [1.0..10.0] (engine computes final RCS = 0.45*REL + 0.35*AUTH + 0.20*REC)." },
      rel_reason: { type: "string", description: "Optional 1-sentence relevance justification." },
      rcs: { type: "number", description: "Backward-compatible alias for rel_score [1.0..10.0]; final RCS is deterministically computed by the engine." },
      quote: { type: "string", description: "Verbatim key excerpt copied directly from the captured snapshot (verified >= 0.90 match)." },
      summary: { type: "string", description: "1-sentence synthesis." },
      method_details: { type: "string", description: "Fill all 3 deep slots (>=12 chars) + bind snapshot_sha256 for automatic DEEP classification." },
      key_metrics: { type: "string", description: "Concrete benchmark numbers/specs from snapshot (>=5 chars, or 'N/A - 定性原文'). Numbers are verified against snapshot." },
      limitations: { type: "string", description: "Explicit limitations, assumptions, or failure modes (>=8 chars)." },
      degraded_reason: { type: "string", description: "If paywalled/anti-bot blocked, omit 3 deep slots and record transparent reason." },
      snapshot_sha256: { type: "string", description: "64-hex SHA-256 returned by zr_web_capture (REQUIRED for DEEP cards)." },
      anchors: { type: "array", items: { type: "string" }, description: "Extracted domain anchors (methods, repos, specs, entities)." },
      origin: { type: "string", enum: ["wave", "critic"], description: "Set to 'critic' for R1 follow-up evidence cards (auto-set if follow_up_id is provided)." },
      follow_up_id: { type: "string", description: "Optional R1 critique target ID (e.g. 'C-001') that this evidence card resolves." }
    }
  };

  reg(makeTool({
    name: "zr_add_evidence",
    description: "Store one or more evidence cards into D1 (evidence_store.json). Deterministically computes RCS = 0.45*REL + 0.35*AUTH + 0.20*REC (>=5.0), verifies verbatim Quote Grounding (>=0.90) against snapshot_sha256, requires snapshot + numeric grounding for DEEP cards, and deduplicates by canonical URL.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir", "items"],
      properties: {
        run_dir: { type: "string" },
        items: { type: "array", items: evItemSchema, description: "One or more evidence items to persist." }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["total_evidence", "summary"],
      properties: {
        total_evidence: { type: "integer" },
        ids: { type: "array", items: { type: "string" } },
        summary: { type: "string" }
      }
    },
    presentTitle: (a) => `Store Evidence (${a.items?.length || 0} card${(a.items?.length || 0) === 1 ? "" : "s"})`,
    render: (_a, v) => [{ type: "text", text: v.summary }],
    async execute(args) {
      const res = addEvidenceItems(args.run_dir, args.items);
      const ids = res.added.map((r) => `${r.id}(${r.read_depth.toUpperCase()}·RCS=${r.rcs_score}${r.quote_grounding === "VERIFIED" ? "·GRD✓" : ""})`);
      return {
        total_evidence: res.total_evidence,
        ids: res.added.map((r) => r.id),
        summary: `[OK] Persisted ${res.added.length} evidence card(s): ${ids.join(", ")} (D1 total: ${res.total_evidence}).`
      };
    }
  }));

  // 7. zr_log_gap
  reg(makeTool({
    name: "zr_log_gap",
    description: "Document a transparent retrieval gap when a stage genuinely lacks accessible high-credibility sources.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir", "stage", "reason"],
      properties: {
        run_dir: { type: "string" },
        stage: { type: "string" },
        reason: { type: "string" }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["stage", "reason"],
      properties: { stage: { type: "string" }, reason: { type: "string" } }
    },
    presentTitle: (a) => `Log Stage Gap · ${a.stage}`,
    render: (_a, v) => [{ type: "text", text: `[GAP LOGGED] ${v.stage}: ${v.reason}` }],
    async execute(args) {
      return logStageGap(args.run_dir, args.stage, args.reason);
    }
  }));

  // 8. zr_inspect_local
  reg(makeTool({
    name: "zr_inspect_local",
    description: "M2 ONLY: Read-only inspection of the user's local workspace (list inventory when file is omitted, or read exact line-numbered slices of a local file).",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir"],
      properties: {
        run_dir: { type: "string" },
        file: { type: "string", description: "Relative file path inside workspace; omit to list workspace inventory." },
        start: { type: "integer", description: "1-based start line (default: 1)." },
        end: { type: "integer", description: "1-based end line (default: 120)." }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["text"],
      properties: { text: { type: "string" } }
    },
    presentTitle: (a) => a.file ? `Inspect Local · ${a.file}` : "Inspect Local Workspace Inventory",
    render: (_a, v) => [{ type: "text", text: v.text }],
    async execute(args) {
      const res = inspectLocalWorkspace(args.run_dir, args);
      if (args.file) {
        return { text: `[LOCAL ${res.file} | lines ${res.start_line}-${res.end_line} of ${res.total_lines}]\n${res.content}` };
      }
      const list = (res.files || []).map((f) => `  - ${f.rel_path} (${f.size} B)`).join("\n");
      return { text: `[WORKSPACE ${res.workspace_dir} | mode=${res.mode} | ${res.file_count} files${res.truncated ? " (capped)" : ""}]\n${list}` };
    }
  }));

  // 9. zr_add_local_fact
  reg(makeTool({
    name: "zr_add_local_fact",
    description: "M2 ONLY: Register verified local facts into D2 (local_profile.json). Strictly checks file existence and real line bounds.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir", "items"],
      properties: {
        run_dir: { type: "string" },
        items: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["file", "lines", "category", "summary"],
            properties: {
              file: { type: "string" },
              lines: { type: "string", description: "Line range e.g. '12-28'." },
              category: { type: "string", description: "e.g. arch, deps, model, perf, config, risk." },
              summary: { type: "string" }
            }
          }
        }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["total_local_facts", "summary"],
      properties: { total_local_facts: { type: "integer" }, summary: { type: "string" } }
    },
    presentTitle: (a) => `Register D2 Local Facts (${a.items?.length || 0})`,
    render: (_a, v) => [{ type: "text", text: v.summary }],
    async execute(args) {
      const res = addLocalFacts(args.run_dir, args.items);
      return {
        total_local_facts: res.total_local_facts,
        summary: `[OK] Registered ${res.added.length} local fact(s): ${res.added.map((a) => `${a.id}(${a.file}:${a.lines})`).join(", ")}`
      };
    }
  }));

  // 10. zr_add_cross_finding
  reg(makeTool({
    name: "zr_add_cross_finding",
    description: "M2 ONLY: Register bidirectional cross-identification findings X1 = D1 ⊗ D2 anchoring external [S*-###] IDs to local [L-###] IDs.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir", "items"],
      properties: {
        run_dir: { type: "string" },
        items: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["type", "priority", "tier", "ext_ids", "local_ids", "finding", "action"],
            properties: {
              type: { type: "string", enum: ["GAP", "CONFLICT", "OPPORTUNITY", "RISK"] },
              priority: { type: "string", enum: ["P0", "P1", "P2"] },
              tier: { type: "string", enum: ["VERIFIED_FACT", "INFERRED_HYPOTHESIS", "LAB_CHECK_REQUIRED"] },
              ext_ids: { type: "array", items: { type: "string" } },
              local_ids: { type: "array", items: { type: "string" } },
              finding: { type: "string" },
              action: { type: "string" },
              verify_step: { type: "string" }
            }
          }
        }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["total_cross_findings", "summary"],
      properties: { total_cross_findings: { type: "integer" }, summary: { type: "string" } }
    },
    presentTitle: (a) => `Register X1 Cross Findings (${a.items?.length || 0})`,
    render: (_a, v) => [{ type: "text", text: v.summary }],
    async execute(args) {
      const res = addCrossFindings(args.run_dir, args.items);
      return {
        total_cross_findings: res.total_cross_findings,
        summary: `[OK] Registered ${res.added.length} cross finding(s): ${res.added.map((a) => `${a.id}(${a.type}/${a.priority})`).join(", ")}`
      };
    }
  }));

  // 11. zr_export_context
  reg(makeTool({
    name: "zr_export_context",
    description: "Export weight-prioritized synthesis_context.md containing the Must-Synthesize DEEP Cards Checklist, Cross-Stage Anchor Overlap Map, full D1 evidence, and (in M2) ready-to-paste D2 & X1 Markdown tables.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir"],
      properties: {
        run_dir: { type: "string" }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["path", "report_path", "deep_cards", "cross_stage_anchors", "summary"],
      properties: {
        path: { type: "string" },
        report_path: { type: "string" },
        deep_cards: { type: "integer" },
        cross_stage_anchors: { type: "integer" },
        summary: { type: "string" }
      }
    },
    presentTitle: () => "Export Pre-Synthesis Context Packet",
    render: (_a, v) => [{ type: "text", text: v.summary }],
    async execute(args) {
      const res = exportSynthesisContext(args.run_dir);
      const summary = [
        `[OK] Exported synthesis context: ${res.path}`,
        `TARGET REPORT : ${res.report_path} (Mode: ${res.mode})`,
        `SCAFFOLDING   : ${res.deep_cards} DEEP cards to synthesize (D_UTIL >= 80%) · ${res.cross_stage_anchors} cross-stage triangulation anchors`,
        `Read ${res.path} before drafting outputs/report.md.`
      ].join("\n");
      return {
        path: res.path,
        report_path: res.report_path,
        deep_cards: res.deep_cards,
        cross_stage_anchors: res.cross_stage_anchors,
        summary
      };
    }
  }));

  // 12. zr_verify
  reg(makeTool({
    name: "zr_verify",
    description: "Run V1 verification gates (Q_k, D_k, D_UTIL>=80%, C_COV>=65%, MIN_TABLES, M1/M2 invariant, P_VAL=1.00, P0 privacy), idempotently append Part III to outputs/report.md, render outputs/report.html & outputs/README.md, and cryptographically seal manifest.json (SHA-256).",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir"],
      properties: {
        run_dir: { type: "string" }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["status", "c_cov", "deep_util_str", "p_val_str", "manifest_seal", "summary"],
      properties: {
        status: { type: "string" },
        c_cov: { type: "number" },
        deep_util_str: { type: "string" },
        p_val_str: { type: "string" },
        manifest_seal: { type: "string" },
        issues: { type: "array", items: { type: "string" } },
        summary: { type: "string" }
      }
    },
    presentTitle: () => "Verify Report & Seal SHA-256 Manifest",
    render: (_a, v) => [{ type: "text", text: v.summary }],
    async execute(args) {
      const vr = verifyRun(args.run_dir);
      const detail = getRunDetail(args.run_dir);
      const lines = [
        `=== V1 VERIFICATION GATE RESULT: ${vr.status} (iter ${vr.iteration}) ===`,
        `W_MODE       : ${detail.state.mode} (${vr.mode_check_detail})`,
        `C_COV        : ${(vr.c_cov * 100).toFixed(1)}% (${vr.cited_blocks}/${vr.substantive_blocks} sentences)`,
        `Q_GRD        : ${vr.quote_grounding_str} (${vr.quote_grounding_ok ? "PASS" : "FAIL"})`,
        `DEEP_READ    : ${vr.deep_read_summary}`,
        `D_UTIL       : ${vr.deep_util_str}`,
        `CITE_PREC    : ${vr.cite_prec_str} (${vr.cite_prec_ok ? "PASS" : "FAIL"})`,
        `P_VAL        : ${vr.p_val_str}`,
        `P0 PRIVACY   : ${vr.privacy_ok ? "PASS (0 unresolved)" : `BLOCKED (${vr.unresolved_privacy_alerts.length} unresolved)`}`,
        ...(vr.critic_enabled ? [`R1 CRITIC    : ${vr.critic_summary} (${vr.critic_ok ? "PASS" : "FAIL"})`] : []),
        ...(vr.cross_domain ? [`XDOM TRANSFER: ${vr.xdom_summary} (${vr.xdom_ok ? "PASS" : "FAIL"})`] : []),
        `MANIFEST SEAL: sha256:${vr.manifest_seal} (${vr.snapshot_count} snapshots)`,
        `DELIVERABLES : ${detail.state.outputs_dir} -> [README.md, report.md, report.html]`
      ];
      if (vr.issues.length > 0) {
        lines.push("\nISSUES TO FIX (L1 LOOP):");
        vr.issues.forEach((iss, i) => lines.push(`  ${i + 1}. ${iss}`));
      }
      return {
        status: vr.status,
        c_cov: vr.c_cov,
        deep_util_str: vr.deep_util_str,
        p_val_str: vr.p_val_str,
        manifest_seal: vr.manifest_seal || "",
        issues: vr.issues,
        summary: lines.join("\n")
      };
    }
  }));

  // 13. zr_log_critique (R1 · DEEP automatic critic follow-up & conclusion evolution)
  const critiqueItemSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
      id: { type: "string", description: "Omit to create a new target (C-001..); pass existing ID (e.g. 'C-001') to update with verdict, resolution, and followup_ev_ids." },
      type: { type: "string", enum: ["CONTRADICTION", "FALSIFICATION", "BLIND_SPOT", "M2_MIGRATION"], description: "Follow-up category." },
      initial_claim: { type: "string", description: "Preliminary conclusion or claim being stress-tested (>=8 chars)." },
      question: { type: "string", description: "Concrete second-order follow-up question to investigate (>=8 chars)." },
      related_ev_ids: { type: "array", items: { type: "string" }, description: "Round 1 D1 evidence IDs that surfaced this tension/gap." },
      verdict: { type: "string", enum: ["OPEN", "CONFIRMED", "REVISED", "REFUTED"], description: "OPEN when planning; CONFIRMED / REVISED / REFUTED after targeted re-search." },
      resolution: { type: "string", description: "How the targeted re-search resolved the tension and evolved the conclusion (>=10 chars when verdict != OPEN)." },
      followup_ev_ids: { type: "array", items: { type: "string" }, description: "D1 evidence IDs collected during R1 follow-up that justify the resolution." }
    }
  };

  reg(makeTool({
    name: "zr_log_critique",
    description: "Register or resolve R1 Critic Follow-Up targets (required in DEEP mode). Use before Wave 4 to log 2-4 sharpest contradictions, falsification tests, blind spots, or M2 migration pitfalls; call again with id + verdict + resolution + followup_ev_ids after targeted re-search.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir", "items"],
      properties: {
        run_dir: { type: "string" },
        items: { type: "array", items: critiqueItemSchema, description: "One or more critique targets to create or resolve." }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["total_critiques", "resolved_critiques", "summary"],
      properties: {
        total_critiques: { type: "integer" },
        resolved_critiques: { type: "integer" },
        ids: { type: "array", items: { type: "string" } },
        summary: { type: "string" }
      }
    },
    presentTitle: (a) => `R1 Critic Follow-Up (${a.items?.length || 0})`,
    render: (_a, v) => [{ type: "text", text: v.summary }],
    async execute(args) {
      const res = logCritiqueItems(args.run_dir, args.items);
      const ids = res.saved.map((c) => `${c.id}(${c.type}:${c.verdict})`);
      return {
        total_critiques: res.total_critiques,
        resolved_critiques: res.resolved_critiques,
        ids: res.saved.map((c) => c.id),
        summary: `[OK] R1 critique log updated: ${ids.join(", ")} (resolved ${res.resolved_critiques}/${res.total_critiques}).`
      };
    }
  }));

  // 14. zr_add_cross_domain (XDOM · DEEP opt-in horizontal cross-domain analogical transfer)
  const xdomItemSchema = {
    type: "object",
    additionalProperties: false,
    required: [
      "source_domain",
      "target_bottleneck",
      "primary_ev_ids",
      "mechanism_title",
      "source",
      "quote",
      "isomorphic_mapping",
      "transfer_hypothesis",
      "mismatch_bounds"
    ],
    properties: {
      source_domain: { type: "string", description: "Adjacent horizontal domain (e.g., '推荐系统 / 向量检索', '计算机视觉', '操作系统虚拟内存')." },
      target_bottleneck: { type: "string", description: "Abstracted core bottleneck in the primary domain (>=10 chars)." },
      primary_ev_ids: { type: "array", items: { type: "string" }, description: "At least 1 valid Round 1 D1 evidence ID anchoring the primary bottleneck." },
      mechanism_title: { type: "string", description: "Concrete mechanism/algorithm/paper in the adjacent domain." },
      source: { type: "string", description: "Primary source URL, DOI, or repo fetched via zr_web_capture." },
      date: { type: "string" },
      authority: { type: "string" },
      rcs: { type: "number", description: "Source quality score [5.0..10.0]." },
      quote: { type: "string", description: "Verbatim excerpt from the fetched adjacent-domain source." },
      snapshot_sha256: { type: "string", description: "Optional 64-hex SHA-256 returned by zr_web_capture." },
      isomorphic_mapping: { type: "string", description: "Explicit structural mapping Source X <-> Target Y (>=15 chars)." },
      transfer_hypothesis: { type: "string", description: "Concrete transferable mechanism idea for the primary domain (>=12 chars; auto-tagged INFERRED_HYPOTHESIS)." },
      mismatch_bounds: { type: "string", description: "Mandatory failure boundary / why it cannot be copy-pasted blindly (>=12 chars)." }
    }
  };

  reg(makeTool({
    name: "zr_add_cross_domain",
    description: "Store validated Cross-Domain Analogical Transfer cards ([XD-001].., always tagged INFERRED_HYPOTHESIS) for DEEP runs with cross_domain=true. Enforces primary bottleneck citation, real fetched source quote, explicit structural mapping, and failure bounds to prevent superficial analogies.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir", "items"],
      properties: {
        run_dir: { type: "string" },
        items: { type: "array", items: xdomItemSchema, description: "One or more cross-domain transfer cards." }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["total_cross_domain", "summary"],
      properties: {
        total_cross_domain: { type: "integer" },
        ids: { type: "array", items: { type: "string" } },
        summary: { type: "string" }
      }
    },
    presentTitle: (a) => `Cross-Domain Transfer (${a.items?.length || 0})`,
    render: (_a, v) => [{ type: "text", text: v.summary }],
    async execute(args) {
      const res = addCrossDomainTransfers(args.run_dir, args.items);
      const ids = res.added.map((x) => `${x.id}(${x.source_domain}${x.snapshot_sha256 ? "+SHA" : ""})`);
      return {
        total_cross_domain: res.total_cross_domain,
        ids: res.added.map((x) => x.id),
        summary: `[OK] Persisted ${res.added.length} cross-domain transfer card(s) [INFERRED_HYPOTHESIS]: ${ids.join(", ")} (total: ${res.total_cross_domain}).`
      };
    }
  }));

  // 15. zr_audit_claims (Independent Claim-Level Citation Precision Audit -> CITE_PREC)
  const claimVerdictSchema = {
    type: "object",
    additionalProperties: false,
    required: ["claim_id", "verdict"],
    properties: {
      claim_id: { type: "string", description: "Claim ID returned by zr_audit_claims extraction (e.g., 'CLM-001')." },
      verdict: { type: "string", enum: ["SUPPORTED", "PARTIAL", "UNSUPPORTED"], description: "Whether the cited evidence card(s) genuinely support the claim." },
      reason: { type: "string", description: "Concise rationale, especially for PARTIAL or UNSUPPORTED verdicts." }
    }
  };

  reg(makeTool({
    name: "zr_audit_claims",
    description: "Independent Claim-Level Citation Precision audit (CITE_PREC, mandatory in DEEP before zr_verify PASS). Call WITHOUT `verdicts` to extract cited (claim, evidence) pairs from Part I of report.md; then let a fresh-context read-only Verifier subagent grade each pair and call again WITH `verdicts` to compute CITE_PREC (>= 85%, 0 UNSUPPORTED).",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["run_dir"],
      properties: {
        run_dir: { type: "string" },
        max_claims: { type: "integer", description: "Max cited claims to extract (5-40, default 25; prioritizes quantitative claims)." },
        verdicts: { type: "array", items: claimVerdictSchema, description: "Omit to extract claims; provide graded verdicts to persist & compute CITE_PREC." }
      }
    },
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["status", "total_claims", "evaluated", "summary"],
      properties: {
        status: { type: "string" },
        total_claims: { type: "integer" },
        evaluated: { type: "integer" },
        cite_precision: { type: "number" },
        unsupported: { type: "integer" },
        summary: { type: "string" }
      }
    },
    presentTitle: (a) => a.verdicts?.length ? `Record Claim Verdicts (${a.verdicts.length})` : "Extract Claims for Verification",
    render: (_a, v) => [{ type: "text", text: v.summary }],
    async execute(args) {
      const res = auditClaims(args.run_dir, args.verdicts || null, args.max_claims || 25);
      if (!args.verdicts || args.verdicts.length === 0) {
        const preview = (res.claims || []).map((c) => {
          const cardsStr = (c.cited_cards || []).map((k) => {
            const passStr = (k.evidence_passages || []).length > 0
              ? `\n      raw_passages: ${(k.evidence_passages || []).map((p, idx) => `(${idx + 1}) "${String(p).slice(0, 220)}"`).join(" | ")}`
              : "";
            return `    [${k.id}] (prov=${k.snapshot_provenance || "none"}, grd=${k.quote_grounded || "N/A"}) quote="${String(k.quote || "").slice(0, 200)}"${passStr}`;
          }).join("\n");
          return `- ${c.claim_id} (${c.cited_ids.join(",")}): ${c.claim_text}\n${cardsStr}`;
        }).join("\n");
        return {
          status: res.status,
          total_claims: res.total_claims,
          evaluated: res.evaluated,
          cite_precision: 0,
          unsupported: 0,
          summary: `[CLAIMS EXTRACTED: ${res.total_claims} hash-sampled claims -> claims_audit.json (report_sha256=${String(res.report_sha256 || "").slice(0, 12)})]\nGrade ALL ${res.total_claims} claims strictly against their raw snapshot passages & quotes in an independent context, then call zr_audit_claims with verdicts:\n${preview}`
        };
      }
      return {
        status: res.status,
        total_claims: res.total_claims,
        evaluated: res.evaluated,
        cite_precision: Number(res.cite_precision || 0),
        unsupported: Number(res.unsupported || 0),
        summary: `[CLAIM AUDIT ${res.status}] CITE_PREC=${Math.round((res.cite_precision || 0) * 100)}% (${res.supported} SUPPORTED / ${res.partial} PARTIAL / ${res.unsupported} UNSUPPORTED; evaluated ${res.evaluated}/${res.total_claims}).`
      };
    }
  }));

  return () => {
    for (const d of disposers) {
      try { d(); } catch {}
    }
  };
}
