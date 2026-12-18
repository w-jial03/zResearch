#!/usr/bin/env node
/**
 * Comprehensive verification suite for `zresearch`:
 *  1. Syntax check of all host & client bundles
 *  2. Engine E2E (M1 + M2, 466 seeds, D_UTIL gate, P_VAL=1.00, P0 privacy, zero nested <button>)
 *  3. Content-Addressed Snapshot & SHA-256 Manifest sealing + tamper detection test
 *  4. Host Cordis plugin mount (mock ctx.tools, ctx.skills, ctx.webServer, ctx.web) + live HTTP route checks
 *  5. Client bundle (`window.__ModuleLoader__.load`) execution & slot registration check
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { apply, name as pluginName } from "../lib/index.js";
import {
  addCrossDomainTransfers,
  addCrossFindings,
  addEvidenceItems,
  addLocalFacts,
  auditClaims,
  checkRunPrivacy,
  exportSynthesisContext,
  getRunDetail,
  getStageGuide,
  initRun,
  inspectLocalWorkspace,
  listWorkspaceRuns,
  logCritiqueItems,
  logQueries,
  preflightWorkspace,
  verifyRun,
  verifyRunManifest
} from "../lib/engine/engine.js";
import { storeSnapshot, readSnapshot } from "../lib/engine/store.js";
import { renderInline } from "../lib/engine/renderer.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

// 1. Node syntax check on all JS artifacts
for (const rel of [
  "lib/index.js",
  "lib/client.js",
  "lib/shared/constants.js",
  "lib/engine/store.js",
  "lib/engine/grounding.js",
  "lib/engine/engine.js",
  "lib/engine/renderer.js",
  "lib/host/tools.js",
  "lib/host/routes.js"
]) {
  execFileSync(process.execPath, ["--check", path.join(root, rel)]);
}
console.log("[1] Syntax check on all 9 host/client JS modules PASS");

// 2. renderInline zero nested button regression
const validIds = new Set(["S1-001", "S2-001"]);
for (const sample of ["`[S1-001]`", "**`[S2-001]`** `DEEP`", "[S1-001] and `[S2-001]`"]) {
  const out = renderInline(sample, validIds);
  assert.equal(/<button[^>]*>\s*<button/.test(out), false, `Nested button found: ${out}`);
}
console.log("[2] renderInline zero-nested-button regression PASS");

// 3. Weight inference bugfix check (neutral topic must stay balanced, not hijacked by "系统梳理")
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-ar-test-"));
process.env.DSH_HOME = path.join(tmpRoot, ".dsh");
const wsM1 = path.join(tmpRoot, "ws_m1");
fs.mkdirSync(wsM1, { recursive: true });
const pfNeutral = preflightWorkspace({ workspace: wsM1, topic: "机器人资产生成" });
assert.equal(pfNeutral.mode, "M1");
assert.equal(pfNeutral.weight_profile, "balanced");
assert.equal(pfNeutral.critic_enabled, false);
assert.equal(pfNeutral.cross_domain, false);
// Cross-domain must be ignored unless depth === 'deep'
const pfStdXdom = preflightWorkspace({ workspace: wsM1, topic: "语言模型推理", depth: "standard", cross_domain: true });
assert.equal(pfStdXdom.cross_domain, false, "cross_domain must only activate in DEEP depth");
const pfDeepXdom = preflightWorkspace({ workspace: wsM1, topic: "语言模型推理", depth: "deep", cross_domain: true, cross_domain_hints: "视觉模型, 推荐系统" });
assert.equal(pfDeepXdom.critic_enabled, true);
assert.equal(pfDeepXdom.cross_domain, true);
assert.deepEqual(pfDeepXdom.cross_domain_hints, ["视觉模型", "推荐系统"]);
assert.deepEqual(pfDeepXdom.subagent_plan.wave4, ["R1_CRITIC", "XDOM_TRANSFER"]);
const pfDeepNoXdom = preflightWorkspace({ workspace: wsM1, topic: "语言模型推理", depth: "deep", cross_domain: false });
assert.equal(pfDeepNoXdom.critic_enabled, true);
assert.equal(pfDeepNoXdom.cross_domain, false);
assert.deepEqual(pfDeepNoXdom.subagent_plan.wave4, ["R1_CRITIC"], "DEEP without XDOM must still schedule Wave 4 R1");
const pfCustomProfile = preflightWorkspace({
  workspace: wsM1,
  topic: "语言模型推理",
  depth: "standard",
  weight_profile: "custom",
  weights: "S2:CORE,S3:SCAN"
});
assert.equal(pfCustomProfile.weight_profile, "custom");
assert.equal(pfCustomProfile.stage_weights.S2.tier, "CORE");
assert.equal(pfCustomProfile.stage_weights.S3.tier, "SCAN");
const collisionWs = path.join(tmpRoot, "ws_collision");
fs.mkdirSync(collisionWs, { recursive: true });
const collisionA = initRun({ workspace: collisionWs, topic: "collision A", depth: "quick", stages: "S2", max_workers: 1 });
const collisionB = initRun({ workspace: collisionWs, topic: "collision B", depth: "quick", stages: "S2", max_workers: 1 });
assert.notEqual(collisionA.run_dir, collisionB.run_dir, "Runs created in the same second must not share a run directory");
assert.equal(listWorkspaceRuns(collisionWs).length, 2, "Both rapid runs must remain discoverable");
// Explicit empty workspace string must ALWAYS run M1 even if storage_workspace has files!
const wsNonEmptyStorage = path.join(tmpRoot, "ws_storage_desktop");
fs.mkdirSync(wsNonEmptyStorage, { recursive: true });
fs.writeFileSync(path.join(wsNonEmptyStorage, "unrelated_desktop_note.txt"), "hello\n", "utf8");
const pfClearedWs = preflightWorkspace({ workspace: "", storage_workspace: wsNonEmptyStorage, topic: "AI RAN" });
assert.equal(pfClearedWs.mode, "M1", "Empty workspace must stay M1 even when storage_workspace is non-empty");
assert.equal(pfClearedWs.file_count, 0);
assert.equal(pfClearedWs.no_local_project, true);
assert.equal(pfClearedWs.workspace_dir, path.resolve(wsNonEmptyStorage));
const stClearedWs = initRun({ workspace: "", storage_workspace: wsNonEmptyStorage, topic: "AI RAN", stages: "S2", depth: "quick" });
assert.equal(stClearedWs.mode, "M1", "initRun with empty workspace must persist mode=M1");
assert.equal(stClearedWs.local_file_count, 0);
assert.equal(stClearedWs.no_local_project, true);
assert.ok(stClearedWs.run_dir.startsWith(path.resolve(wsNonEmptyStorage)), "Run dir should cleanly land in storage_workspace");
console.log("[3] Pre-flight M1 (incl. cleared-workspace M1 isolation), neutral weight profile & DEEP-only R1/XDOM gating PASS");

// 4. Full M2 E2E + SHA-256 snapshot + D_UTIL failure/pass + Manifest tamper detection
const wsM2 = path.join(tmpRoot, "ws_m2");
fs.mkdirSync(wsM2, { recursive: true });
fs.writeFileSync(
  path.join(wsM2, "nebula_rig_solver.py"),
  [
    "# Proprietary solver module",
    "NEBULA_RIG_PROPRIETARY_9921 = 'internal-config'",
    "INTERNAL_API = 'https://git.nebula-lab.intra/api'",
    ...Array.from({ length: 38 }, (_, i) => `# line ${i + 4}: solver step`)
  ].join("\n") + "\n",
  "utf8"
);

const st = initRun({
  workspace: wsM2,
  topic: "机器人仿真三维资产生成",
  stages: "S2,S3",
  weights: "S2:CORE,S3:SUPPORT",
  depth: "quick"
});
assert.equal(st.mode, "M2");

const guide = getStageGuide(st.run_dir, "S2");
assert.ok(guide.recommended_seeds.length >= 10, "Should return top seeds from 466-URL registry");

// Privacy check P0: must catch filename stem, in-file proprietary identifier, internal domain, AND secrets!
const pq = logQueries(st.run_dir, "S2", ["robot 3D asset generation", "nebula_rig_solver benchmark"]);
assert.equal(pq.privacy_ok, false, "P0 must catch private filename leak");
assert.equal(pq.blocked, true);
const pqContent = checkRunPrivacy(st.run_dir, "search for NEBULA_RIG_PROPRIETARY_9921 benchmarks");
assert.equal(pqContent.privacy_ok, false, "P0 must catch in-file proprietary identifier");
const pqSecret = checkRunPrivacy(st.run_dir, "query with sk-ant-abcdefghijklmnopqrstuvwx1234");
assert.equal(pqSecret.privacy_ok, false, "P0 must catch secret token patterns");
// Remediate S2 query with clean sanitized search so verifyRun P0 gate passes
const pqClean = logQueries(st.run_dir, "S2", ["articulated 3D robot asset generation benchmark"]);
assert.equal(pqClean.privacy_ok, true);

// Snapshot + Evidence ingestion (verifying v1.4 Provenance, Quote Grounding, Stage-Aware DEEP & Boundary/Context Metric Grounding!)
const paperPad = "\nSection 2 Background & Detailed Architecture: ".concat(
  "Articulated 3D object modeling requires jointly reasoning over part geometry, kinematic tree topology, joint axis orientation, motion limits, and physical simulation stability across diverse household and industrial object categories. ".repeat(10)
);
const snap = storeSnapshot(st.run_dir, {
  url: "https://arxiv.org/html/2603.01142v1",
  provenance: "engine_fetch",
  text: [
    "Abstract",
    "ArtLLM autoregressively predicts parts and joints from point clouds to generate articulated 3D assets.",
    paperPad,
    "3 Method",
    "Point Transformer v3 backbone coupled with Qwen3-0.6B autoregressive 128-bin AABB and 4 joint types.",
    "4 Experiments",
    "On PartNet-Mobility, ArtLLM achieves mIoU 0.6884, Type Acc 0.9084, and 19s latency per articulated object. Training used batch size of 64 across 100 categories for 12 hours reaching 58.3% success rate.",
    "5 Limitation",
    "Focuses on household objects; no mass or friction parameter prediction."
  ].join("\n"),
  title: "ArtLLM"
});
assert.equal(snap.sha256.length, 64);
assert.equal(snap.provenance, "engine_fetch");
assert.equal(readSnapshot(st.run_dir, snap.sha256).integrity_ok, true);

const snap2 = storeSnapshot(st.run_dir, {
  url: "https://arxiv.org/html/2603.14010v1",
  provenance: "engine_fetch",
  text: [
    "Abstract",
    "End-to-end autoregressive URDF generation from visual cues using DINOv3 and TripoSG latent encoding.",
    paperPad,
    "3 Method",
    "Autoregressive DiT joint and SDF decoding outputs valid kinematic chains directly.",
    "4 Experiments",
    "Evaluated across articulated benchmarks achieving Part IoU 0.879 and Franka zero-shot 100% / 90% success rates.",
    "5 Limitation",
    "Fixed XYZ serialization order struggles with closed kinematic loops."
  ].join("\n"),
  title: "URDF-Anything+"
});

// Negative / Adversarial tests for v1.4 hard gates (mirroring expert probe_v13.py):
// (a) Paraphrased / fabricated quote must be REJECTED against snapshot
assert.throws(
  () => addEvidenceItems(st.run_dir, [{
    stage: "S2", title: "ArtLLM Paper", source: "https://arxiv.org/html/2603.01142v1", date: "2026-03", authority: "CVPR 2026", rel_score: 9.5,
    quote: "This totally fabricated paraphrase never existed inside the original captured manuscript.",
    snapshot_sha256: snap.sha256
  }]),
  /Quote Grounding FAILED/i,
  "Paraphrased quote must be rejected by Quote Grounding"
);
// (a2) Generic short filler quote must be REJECTED (LOW_INFORMATIVENESS)
assert.throws(
  () => addEvidenceItems(st.run_dir, [{
    stage: "S2", title: "Short Filler", source: "https://arxiv.org/html/2603.01142v1", date: "2026-03", authority: "CVPR 2026", rel_score: 9.0,
    quote: "from point clouds",
    snapshot_sha256: snap.sha256
  }]),
  /LOW_INFORMATIVENESS/i,
  "Generic short quote must fail informativeness check"
);
// (a3) Ellipsis splicing > 2000 chars apart must be REJECTED (SPLICING_OUT_OF_RANGE)
assert.throws(
  () => addEvidenceItems(st.run_dir, [{
    stage: "S2", title: "Far Splice", source: "https://arxiv.org/html/2603.01142v1", date: "2026-03", authority: "CVPR 2026", rel_score: 9.0,
    quote: "ArtLLM autoregressively predicts parts and joints from point clouds ... Focuses on household objects; no mass or friction parameter prediction.",
    snapshot_sha256: snap.sha256
  }]),
  /SPLICING_OUT_OF_RANGE/i,
  "Ellipsis splice spanning > 2000 chars must be rejected"
);
// (b) DEEP card without snapshot OR with inline raw_text (agent_supplied) must be REJECTED
assert.throws(
  () => addEvidenceItems(st.run_dir, [{
    stage: "S2", title: "No Snap DEEP", source: "https://arxiv.org/html/2603.99999", date: "2026-03", authority: "CVPR 2026", rel_score: 9.0,
    quote: "Some quote without snapshot that is long enough to pass length checks.",
    method_details: "Detailed architecture description >= 12 chars.",
    key_metrics: "mIoU 0.75",
    limitations: "Some explicit limitation >= 8 chars."
  }]),
  /requires a captured snapshot_sha256/i,
  "DEEP card without snapshot must be rejected"
);
assert.throws(
  () => addEvidenceItems(st.run_dir, [{
    stage: "S2", title: "Forged RawText DEEP", source: "https://arxiv.org/html/2603.88888", date: "2026-03", authority: "CVPR 2026", rel_score: 9.5,
    quote: "Forged inline agent text pretending to be an academic paper with 99.1% accuracy.",
    raw_text: "Forged inline agent text pretending to be an academic paper with 99.1% accuracy. ".repeat(40),
    method_details: "Detailed fabricated architecture >= 12 chars.",
    key_metrics: "99.1% accuracy",
    limitations: "Fabricated limitations >= 8 chars."
  }]),
  /requires provenance in/i,
  "Agent-supplied raw_text must NOT be allowed to earn DEEP status"
);
// (c) DEEP Metric Grounding adversarial checks (boundary + context co-occurrence + 100% for <=3 numbers)
assert.throws(
  () => addEvidenceItems(st.run_dir, [{
    stage: "S2", title: "Forged Substring Metric", source: "https://arxiv.org/html/2603.01142v1", date: "2026-03", authority: "CVPR 2026", rel_score: 9.5,
    quote: "ArtLLM autoregressively predicts parts and joints from point clouds to generate articulated 3D assets.",
    method_details: "Point Transformer v3 + Qwen3-0.6B autoregressive 128-bin AABB.",
    key_metrics: "improves by 8.3%",
    limitations: "Focuses on household objects; no mass prediction.",
    snapshot_sha256: snap.sha256
  }]),
  /DEEP Metric Grounding FAILED/i,
  "8.3% must NOT substring-match 58.3%"
);
assert.throws(
  () => addEvidenceItems(st.run_dir, [{
    stage: "S2", title: "Forged Cross-Context Metric", source: "https://arxiv.org/html/2603.01142v1", date: "2026-03", authority: "CVPR 2026", rel_score: 9.5,
    quote: "ArtLLM autoregressively predicts parts and joints from point clouds to generate articulated 3D assets.",
    method_details: "Point Transformer v3 + Qwen3-0.6B autoregressive 128-bin AABB.",
    key_metrics: "success rate 64%; 100 FPS",
    limitations: "Focuses on household objects; no mass prediction.",
    snapshot_sha256: snap.sha256
  }]),
  /DEEP Metric Grounding FAILED/i,
  "64% / 100 FPS must NOT match batch size of 64 / 100 categories"
);
assert.throws(
  () => addEvidenceItems(st.run_dir, [{
    stage: "S2", title: "2 Real + 1 Fake Metric", source: "https://arxiv.org/html/2603.01142v1", date: "2026-03", authority: "CVPR 2026", rel_score: 9.5,
    quote: "ArtLLM autoregressively predicts parts and joints from point clouds to generate articulated 3D assets.",
    method_details: "Point Transformer v3 + Qwen3-0.6B autoregressive 128-bin AABB.",
    key_metrics: "58.3% success; 12 hours training; 999 TFLOPS",
    limitations: "Focuses on household objects; no mass prediction.",
    snapshot_sha256: snap.sha256
  }]),
  /DEEP Metric Grounding FAILED/i,
  "2 real + 1 fake number (<=3 numbers requires 100%) must be rejected"
);
// (d) Low-authority 2019 CSDN blog even with REL=10 must be REJECTED by independent AUTH >= 5.5 hard gate
assert.throws(
  () => addEvidenceItems(st.run_dir, [{
    stage: "S2", title: "CSDN High REL Blog", source: "https://blog.csdn.net/user123/article/1", date: "2019-05", authority: "IEEE", rel_score: 10.0,
    quote: "Unverified CSDN blog claim trying to game REL=10 and authority=IEEE."
  }]),
  /AUTH=4\.5 is below hard gate 5\.5/i,
  "Low-trust CSDN blog must be blocked by AUTH >= 5.5 even with REL=10 and spoofed authority"
);

const addRes = addEvidenceItems(st.run_dir, [
  {
    stage: "S2", title: "ArtLLM Paper", source: "https://arxiv.org/html/2603.01142v1", date: "2026-03", authority: "CVPR 2026", rel_score: 9.5,
    quote: "ArtLLM autoregressively predicts parts and joints from point clouds to generate articulated 3D assets.",
    method_details: "Point Transformer v3 + Qwen3-0.6B autoregressive 128-bin AABB and 4 joint types.",
    key_metrics: "mIoU 0.6884, Type Acc 0.9084, 19s latency",
    limitations: "Focuses on household objects; no mass/friction prediction.",
    snapshot_sha256: snap.sha256,
    anchors: ["ArtLLM", "OpenUSD"]
  },
  {
    stage: "S2", title: "URDF-Anything+ Paper", source: "https://arxiv.org/html/2603.14010v1", date: "2026-03", authority: "NeurIPS 2026", rel_score: 9.0,
    quote: "End-to-end autoregressive URDF generation from visual cues using DINOv3 and TripoSG latent encoding.",
    method_details: "DINOv3 + TripoSG latent encoding with autoregressive DiT joint/SDF decoding.",
    key_metrics: "Part IoU 0.879, Franka zero-shot 100%/90%",
    limitations: "Fixed XYZ order struggles with closed kinematic loops.",
    snapshot_sha256: snap2.sha256,
    anchors: ["URDF-Anything+", "Open USD"]
  },
  {
    stage: "S2", title: "Infinigen-Articulated", source: "https://arxiv.org/html/2505.10755v3", date: "2025-10", authority: "CoRL 2026", rel_score: 9.0,
    quote: "Procedural generation of 18 articulated object categories in Blender.",
    anchors: ["Infinigen", "OpenUSD"]
  },
  {
    stage: "S2", title: "SAGE Scene Gen", source: "https://arxiv.org/html/2602.10116v1", date: "2026-02", authority: "CVPR 2026", rel_score: 9.0,
    quote: "Agentic scene generation with visual and Isaac Sim physics critics.",
    anchors: ["SAGE", "Isaac Sim"]
  },
  {
    stage: "S3", title: "README", source: "https://github.com/HorizonRobotics/EmbodiedGen", date: "2026-07", authority: "GitHub Apache-2.0", rel_score: 9.2,
    quote: "Policy-ready 3D worlds deployable across six major simulators.",
    anchors: ["OpenUSD", "IsaacSim"]
  },
  {
    stage: "S3", title: "README", source: "https://github.com/Genesis-Embodied-AI/Genesis", date: "2026-06", authority: "GitHub", rel_score: 9.0,
    quote: "Unified multi-physics simulation platform with differentiable solvers.",
    anchors: ["Genesis", "OpenUSD"]
  }
]);
// Verify canonical URL dedup: two different GitHub repos both titled "README" MUST stay 2 separate cards!
assert.equal(addRes.total_evidence, 6, "Two distinct GitHub repos both titled 'README' must NOT collide");
// Meanwhile adding arxiv.org/abs/2603.01142 (same paper as /html/2603.01142v1) MUST deduplicate in place!
const dedupRes = addEvidenceItems(st.run_dir, [{
  stage: "S2", title: "ArtLLM (abs mirror)", source: "https://arxiv.org/abs/2603.01142", date: "2026-03", authority: "CVPR 2026", rel_score: 9.5,
  quote: "ArtLLM autoregressively predicts parts and joints from point clouds to generate articulated 3D assets."
}]);
assert.equal(dedupRes.total_evidence, 6, "arXiv /abs/ and /html/v1 must canonicalize and dedup into 1 card");
assert.equal(dedupRes.added[0].upgraded, true);
assert.ok(addRes.added[0].rcs_breakdown && addRes.added[0].rcs_breakdown.auth > 8, "Engine must compute RCS breakdown");

// Local D2 + X1
const inv = inspectLocalWorkspace(st.run_dir);
assert.equal(inv.file_count, 1);
addLocalFacts(st.run_dir, [{ file: "nebula_rig_solver.py", lines: "1-20", category: "arch", summary: "Current solver uses single-pass heuristics." }]);
addCrossFindings(st.run_dir, [{
  type: "GAP", priority: "P0", tier: "LAB_CHECK_REQUIRED",
  ext_ids: ["S2-001", "S3-001"], local_ids: ["L-001"],
  finding: "Missing simulator-in-the-loop collision refinement.",
  action: "Integrate collision-volume joint limit optimization.",
  verify_step: "Run 120-step gravity stability test."
}]);

const ctxPkg = exportSynthesisContext(st.run_dir);
assert.ok(ctxPkg.content.includes("Must-Synthesize DEEP Cards"));
assert.ok(ctxPkg.content.includes("**OpenUSD** (spans S2, S3)"));

// First draft citing only S2-001 -> must FAIL D_UTIL (50% < 80%)
const badReport = [
  "# 机器人仿真三维资产生成报告\n\n## Part I · 领域调研报告\n",
  ...Array.from({ length: 12 }, (_, i) => `- 第 ${i + 1} 条具备充分信息密度的技术路线对比分析段落内容，仅引用了一篇深读资料 \`[S2-001]\` 与 \`[S3-001]\`。`),
  "\n---\n\n## Part II · 项目演进与调整建议\n",
  "- `[X-001]` `GAP` `P0` `LAB_CHECK_REQUIRED`：对照 `[S2-001]` 与 `[LOCAL:nebula_rig_solver.py:L1-L20]` 建议引入碰撞修正。"
].join("\n");
fs.writeFileSync(path.join(st.outputs_dir, "report.md"), badReport, "utf8");
const vrFail = verifyRun(st.run_dir);
assert.equal(vrFail.status, "NEEDS_PATCH");
assert.ok(vrFail.issues.some((x) => x.includes("D_UTIL=50.0%")), "Expected D_UTIL failure");

// Fixed draft citing both DEEP cards (100% D_UTIL) -> PASS + sealed manifest
const goodReport = badReport.replace("第 2 条", "第 2 条结合 `[S2-002]` 的潜空间自回归方案，");
fs.writeFileSync(path.join(st.outputs_dir, "report.md"), goodReport, "utf8");
const vrPass = verifyRun(st.run_dir);
assert.equal(vrPass.status, "PASS", `Expected PASS, got issues: ${JSON.stringify(vrPass.issues)}`);
assert.equal(vrPass.manifest_seal.length, 64);

const htmlOut = fs.readFileSync(path.join(st.outputs_dir, "report.html"), "utf8");
assert.equal(/<button[^>]*>\s*<button/.test(htmlOut), false, "Nested button in report.html");
assert.ok(htmlOut.includes("id=\"specTooltip\""));
assert.ok(htmlOut.includes("id=\"evFilterBar\""));
assert.ok(htmlOut.includes("SHA256:"));

// Verify offline manifest integrity & tamper detection
const mOk = verifyRunManifest(st.run_dir);
assert.equal(mOk.ok, true, `Manifest should verify clean: ${JSON.stringify(mOk)}`);
assert.equal(mOk.snapshot_count, 2);
assert.equal(getRunDetail(st.run_dir).manifest.ok, true, "Initial run detail manifest check should be VERIFIED");

// Tamper 1 byte in snapshot -> verifyRunManifest MUST detect tamper!
const snapFile = path.join(st.run_dir, "snapshots", `${snap.sha256}.txt`);
const origSnap = fs.readFileSync(snapFile, "utf8");
fs.writeFileSync(snapFile, origSnap + " TAMPERED", "utf8");
const mTampered = verifyRunManifest(st.run_dir);
assert.equal(mTampered.ok, false, "Tampered snapshot must fail manifest verification!");
assert.equal(getRunDetail(st.run_dir).manifest.ok, false, "run detail must not serve a stale VERIFIED manifest after snapshot tampering");
fs.writeFileSync(snapFile, origSnap, "utf8");
assert.equal(verifyRunManifest(st.run_dir).ok, true);
assert.equal(getRunDetail(st.run_dir).manifest.ok, true, "run detail should return to VERIFIED after restoring the snapshot");

// Incremental trace cache must pick up newly appended events.
const traceBefore = getRunDetail(st.run_dir).trace_total;
fs.appendFileSync(
  path.join(st.run_dir, "trace.jsonl"),
  JSON.stringify({ ts: new Date().toISOString(), event: "QUERY", data: { stage: "S2", query: "incremental trace" } }) + "\n",
  "utf8"
);
assert.equal(getRunDetail(st.run_dir).trace_total, traceBefore + 1, "Trace summary cache must ingest appended events");
console.log("[4] Full M2 E2E + D_UTIL gate + SHA-256 snapshot/manifest tamper test PASS");

// 5. Mock Cordis Host mount + Live HTTP Server test on routes
const registeredTools = [];
let registeredSkillProvider = null;
let registeredRoute = null;

let webFetchCalls = 0;
const mockCtx = {
  tools: { register: (t) => { registeredTools.push(t); return () => {}; } },
  skills: { registerProvider: (fn) => { registeredSkillProvider = fn(); return () => {}; } },
  webServer: { register: (r) => { registeredRoute = r; return () => {}; } },
  web: {
    fetch: async ({ url }) => {
      webFetchCalls += 1;
      return {
        url,
        statusCode: 200,
        body: { kind: "html", content: "<html><body><h1>Abstract</h1><p>Test paper text.</p><h2>3 Method</h2><p>Core mechanism details.</p></body></html>" },
        truncated: false
      };
    }
  },
  get(key) { return this[key]; },
  effect(fn) { return fn(); },
  inject(deps, cb) { cb(this); }
};

assert.equal(pluginName, pkg.name);
apply(mockCtx);
assert.equal(registeredTools.length, 15, `Expected 15 native tools, got ${registeredTools.length}`);
assert.ok(registeredTools.some((t) => t.name === "zr_log_critique"), "Missing zr_log_critique tool");
assert.ok(registeredTools.some((t) => t.name === "zr_add_cross_domain"), "Missing zr_add_cross_domain tool");
assert.ok(registeredTools.some((t) => t.name === "zr_audit_claims"), "Missing zr_audit_claims tool");
assert.ok(registeredSkillProvider, "Skill provider should be registered");
const skillsList = await registeredSkillProvider.list();
assert.equal(skillsList[0].name, "zresearch");
const skillDef = await registeredSkillProvider.get(skillsList[0]);
assert.ok(skillDef.content.includes("zr_web_capture"));

// Test zr_web_capture tool using mocked ctx.web + verify URL snapshot cache reuse
const capTool = registeredTools.find((t) => t.name === "zr_web_capture");
const capOut = await capTool.execute({ run_dir: st.run_dir, url: "https://example.org/paper.html" }, {});
assert.equal(capOut.ok, true);
assert.equal(capOut.snapshot_sha256.length, 64);
assert.ok(capOut.section_index.includes("Abstract"));
assert.equal(webFetchCalls, 1);
const capOutCached = await capTool.execute({ run_dir: st.run_dir, url: "https://example.org/paper.html" }, {});
assert.equal(capOutCached.ok, true);
assert.equal(capOutCached.snapshot_sha256, capOut.snapshot_sha256);
assert.equal(webFetchCalls, 1, "Second capture of exact same URL must reuse local snapshot without extra network fetch");
// Test P0 URL privacy block on zr_web_capture
const capBlocked = await capTool.execute({ run_dir: st.run_dir, url: "https://example.org/search?q=NEBULA_RIG_PROPRIETARY_9921" }, {});
assert.equal(capBlocked.ok, false);
assert.equal(capBlocked.status_code, 403);
assert.equal(webFetchCalls, 1, "Blocked P0 URL must never invoke network fetch");

// Spin up real ephemeral HTTP server using registeredRoute handler
const server = http.createServer((req, res) => registeredRoute.handler(req, res));
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}/api/zresearch`;

try {
  const metaRes = await fetch(`${baseUrl}/meta`).then((r) => r.json());
  assert.equal(metaRes.ok, true);
  assert.equal(metaRes.stage_order.length, 10);
  assert.equal(metaRes.default_workspace, undefined, "meta must not expose the host cwd as the default workspace");

  const bindRes = await fetch(`${baseUrl}/bind-session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ runDir: st.run_dir, sessionId: "sess-test-12345" })
  }).then((r) => r.json());
  assert.equal(bindRes.ok, true);
  assert.equal(bindRes.state.session_id, "sess-test-12345");

  const runsRes = await fetch(`${baseUrl}/runs?workspace=${encodeURIComponent(wsM2)}&scope=current`).then((r) => r.json());
  assert.equal(runsRes.runs.length, 1);
  assert.equal(runsRes.runs[0].session_id, "sess-test-12345");
  assert.equal(runsRes.runs[0].has_activity, true);

  const allRunsRes = await fetch(`${baseUrl}/runs?workspace=${encodeURIComponent(wsM1)}`).then((r) => r.json());
  assert.ok(allRunsRes.runs.some((r) => r.run_id === st.run_id), "Cross-workspace history must preserve runs from other directories");

  const detailRes = await fetch(`${baseUrl}/run?runDir=${encodeURIComponent(st.run_dir)}`).then((r) => r.json());
  assert.equal(detailRes.detail.manifest.ok, true);
  assert.equal(detailRes.detail.session_id, "sess-test-12345");
  assert.equal(detailRes.detail.has_activity, true);
  assert.ok(Array.isArray(detailRes.detail.recent_trace) && detailRes.detail.recent_trace.length >= 6);
  assert.ok(detailRes.detail.recent_trace.some((e) => e.event === "WEB_CAPTURE"), "Expected WEB_CAPTURE trace event");
  assert.ok(detailRes.detail.recent_trace.some((e) => e.event === "STAGE_GUIDE"), "Expected STAGE_GUIDE trace event");
  assert.ok(detailRes.detail.recent_trace.some((e) => e.event === "SESSION_BOUND"), "Expected SESSION_BOUND trace event");

  const repHtml = await fetch(`${baseUrl}/report?runDir=${encodeURIComponent(st.run_dir)}`).then((r) => r.text());
  assert.ok(repHtml.includes("DSH-ZRESEARCH UNIFIED DELIVERABLE"));

  const snapRes = await fetch(`${baseUrl}/snapshot?runDir=${encodeURIComponent(st.run_dir)}&sha256=${snap.sha256}`).then((r) => r.json());
  assert.equal(snapRes.snapshot.integrity_ok, true);
} finally {
  server.close();
}
console.log("[5] Cordis host mount (15 tools + skill + ctx.web capture + URL cache reuse + P0 URL block + bind-session + live trace + HTTP routes) PASS");

// 6. Test client bundle execution (`window.__ModuleLoader__.load`), 4 slots & paired session dispatch
let loadedBundle = null;
globalThis.window = {
  __ModuleLoader__: {
    load(entry) { loadedBundle = entry; }
  }
};
const clientCode = fs.readFileSync(path.join(root, "lib/client.js"), "utf8");
new Function(clientCode)();
assert.ok(
  loadedBundle && loadedBundle.id === pkg.name,
  `Client bundle failed to register with __ModuleLoader__ (expected ${pkg.name})`
);

const mockReact = {
  createElement: (...args) => args,
  useState: (init) => [typeof init === "function" ? init() : init, () => {}],
  useEffect: () => {},
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useRef: () => ({ current: null })
};
const clientExports = loadedBundle.factory((mod) => {
  if (mod === "react") return mockReact;
  throw new Error("Unexpected require: " + mod);
});
const registeredSlots = [];
const sessionOps = { opened: [], renamed: [], prompted: [] };
const mockClientCtx = {
  slots: {
    inject(_name, fn) { fn(); },
    register(opts, comp) { registeredSlots.push({ opts, comp }); return () => {}; }
  },
  workspaces: {
    create: async ({ path: p }) => ({ workspaceId: "ws-mock-1", path: p }),
    list: { getSnapshot: () => ({ items: [{ workspaceId: "ws-mock-1", path: "/tmp/ws" }] }) }
  },
  uiWorkspace: {
    connectWorkspace: async (wsId) => `sess-for-${wsId}`,
    openSession: (sid) => { sessionOps.opened.push(sid); }
  },
  sessions: {
    create: async ({ workspaceId }) => {
      assert.equal(workspaceId, "ws-mock-1");
      return `sess-created-${workspaceId}`;
    },
    list: { getSnapshot: () => ({ items: [{ id: "sess-created-ws-mock-1", workspaceId: "ws-mock-1" }] }) },
    using: async (sid, opts, fn) => {
      assert.equal(opts.source, "controllerOperation");
      return fn({
        sessionId: sid,
        ready: Promise.resolve({
          session: {
            rename: async (t) => { sessionOps.renamed.push({ sid, title: t }); return { ok: true, value: { title: t, seq: 1 } }; },
            prompt: async (blocks, mode) => { sessionOps.prompted.push({ sid, blocks, mode }); return { ok: true, value: { accepted: true } }; }
          }
        })
      });
    }
  },
  get(key) { return this[key]; }
};
clientExports.apply(mockClientCtx);
assert.deepEqual(
  registeredSlots.map((s) => s.opts.name).sort(),
  ["conversation.input.dock", "conversation.session.header.actions", "shell.overlay", "sidebar.footer.action"]
);
// Verify paired session bridge directly by invoking preview helper + host bridge check
const testUi = clientExports.__createClientForPreview(mockReact);
assert.equal(typeof testUi.SessionProgressDock, "function");
console.log("[6] Client bundle __ModuleLoader__ registration & 4 UI slots (incl. conversation.input.dock) PASS");

// 7. DEEP mode R1 Critic Follow-Up + XDOM Cross-Domain Transfer E2E verification
const wsDeep = path.join(tmpRoot, "ws_deep");
fs.mkdirSync(wsDeep, { recursive: true });
const stDeep = initRun({
  workspace: wsDeep,
  topic: "大语言模型长上下文推理架构",
  stages: "S2",
  weights: "S2:SCAN",
  depth: "deep",
  cross_domain: true,
  cross_domain_hints: "推荐系统, 操作系统"
});
assert.equal(stDeep.critic_enabled, true);
assert.equal(stDeep.cross_domain, true);

// Add 2 base S2 cards + 3 critic follow-up cards
addEvidenceItems(stDeep.run_dir, [
  { stage: "S2", title: "Base Paper A", source: "https://arxiv.org/abs/2601.00001", date: "2026-01", authority: "ICLR 2026", rcs: 9.0, quote: "KV cache bandwidth dominates long-context decoding latency." },
  { stage: "S2", title: "Base Paper B", source: "https://arxiv.org/abs/2601.00002", date: "2026-01", authority: "ICML 2026", rcs: 8.8, quote: "Sparse attention claims 8x speedup on synthetic needle tests." }
]);
const cInit = logCritiqueItems(stDeep.run_dir, [
  { type: "CONTRADICTION", initial_claim: "稀疏注意力在长上下文下可稳定提速 8 倍", question: "真实端到端吞吐与合成测试为何差异巨大？", related_ev_ids: ["S2-001", "S2-002"] },
  { type: "FALSIFICATION", initial_claim: "KV 压缩不会显著伤害多跳推理精度", question: "在多跳检索/代码补全场景是否存在反例与崩溃点？", related_ev_ids: ["S2-001"] }
]);
assert.equal(cInit.total_critiques, 2);
assert.equal(cInit.resolved_critiques, 0);

// Follow-up cards for R1
addEvidenceItems(stDeep.run_dir, [
  { stage: "S2", title: "Followup Benchmark C", source: "https://arxiv.org/abs/2602.00003", date: "2026-02", authority: "MLSys 2026", rcs: 9.2, quote: "End-to-end throughput speedup drops to 1.8x once index overhead is counted.", follow_up_id: "C-001" },
  { stage: "S2", title: "Followup Failure Study D", source: "https://arxiv.org/abs/2602.00004", date: "2026-02", authority: "ACL 2026", rcs: 9.1, quote: "Aggressive KV eviction loses 24% accuracy on multi-hop code tracing.", follow_up_id: "C-002" },
  { stage: "S2", title: "Followup Ablation E", source: "https://arxiv.org/abs/2602.00005", date: "2026-02", authority: "NeurIPS 2026", rcs: 9.0, quote: "Hybrid dense-sink + top-k block retrieval recovers 96% multi-hop accuracy.", follow_up_id: "C-002" }
]);
const cRes = logCritiqueItems(stDeep.run_dir, [
  { id: "C-001", verdict: "REVISED", resolution: "实测端到端加速因索引开销回落至 1.8x，8x 仅存在于算子微基准。", followup_ev_ids: ["S2-003"] },
  { id: "C-002", verdict: "REFUTED", resolution: "激进 KV 驱逐在多跳代码任务掉点 24%，需结合保留 Sink 块混合检索。", followup_ev_ids: ["S2-004", "S2-005"] }
]);
assert.equal(cRes.resolved_critiques, 2);

// XDOM Cross-Domain Transfer cards
const xdRes = addCrossDomainTransfers(stDeep.run_dir, [
  {
    source_domain: "推荐系统 / 向量检索",
    target_bottleneck: "超长上下文下百万级 KV Block 的毫秒级稀疏召回延迟瓶颈",
    primary_ev_ids: ["S2-001"],
    mechanism_title: "两阶段粗排-精排与冷热分层倒排索引",
    source: "https://arxiv.org/abs/2501.11111",
    date: "2025-01",
    authority: "KDD 2025",
    rcs: 9.0,
    quote: "Two-stage coarse-to-fine retrieval bounds tail latency under 3ms at million scale.",
    isomorphic_mapping: "推荐候选物料池 ↔ KV Block 池；用户 Query 向量 ↔ 当前 Decoding Step Q 向量",
    transfer_hypothesis: "引入极低维度粗排索引预筛 Top-64 KV Block，再做精排注意力计算以压低带宽开销。",
    mismatch_bounds: "推荐物料索引可离线构建，而自回归 KV 持续动态增长，需增量维护索引且无法直接复用静态 IVF 图。"
  },
  {
    source_domain: "操作系统虚拟内存",
    target_bottleneck: "长序列显存碎片化与冷 KV 换入换出导致的尾延迟抖动",
    primary_ev_ids: ["S2-001", "S2-003"],
    mechanism_title: "Working-Set 预取与非均匀页表置换策略",
    source: "https://dl.acm.org/doi/10.1145/1234567",
    date: "2025-05",
    authority: "SOSP 2025",
    rcs: 8.9,
    quote: "Working-set guided prefetching cuts page-fault stall time by 61%.",
    isomorphic_mapping: "OS 内存页工作集 ↔ 注意力高频命中 KV 页；缺页中断 ↔ Host-to-Device PCIe 换入阻塞",
    transfer_hypothesis: "按层间注意力轨迹预测下一层热 KV 页并异步 PCIe 预取，掩盖卸载延迟。",
    mismatch_bounds: "OS 页访问具备强空间局部性，而 Transformer 跨层注意力突变时预取命中率会骤降并挤占 PCIe 带宽。"
  }
]);
assert.equal(xdRes.total_cross_domain, 2);
const ctxDeep = exportSynthesisContext(stDeep.run_dir);
assert.ok(ctxDeep.content.includes("R1 · Critic Follow-Up"));
assert.ok(ctxDeep.content.includes("XDOM · Cross-Domain Analogical Transfer"));

const deepReport = [
  "# 大语言模型长上下文推理架构深度研究\n\n## Part I · 领域调研报告\n",
  "| 方案 | 实测端到端加速 | 多跳精度 | 来源 |\n| --- | --- | --- | --- |\n| 稀疏检索 | 1.8x | 96% | `[S2-003]` `[S2-005]` |\n",
  "| 场景 | 推荐架构 | 风险边界 | 来源 |\n| --- | --- | --- | --- |\n| 长代码多跳 | Sink+TopK 混合 | 激进驱逐掉点 24% | `[S2-004]` `[S2-005]` |\n",
  ...Array.from({ length: 30 }, (_, i) => `- 第 ${i + 1} 条面向大语言模型长上下文推理瓶颈与内存带宽约束的深入机理分析与实证推演，交叉引用 \`[S2-001]\`、\`[S2-002]\`、\`[S2-003]\`、\`[S2-004]\`、\`[S2-005]\`。`),
  "\n### 结论演化与反证核查（R1）\n",
  "- `[C-001]` `CONTRADICTION` `REVISED`：初版误信微基准 8x 加速 `[S2-002]`，追查 `[S2-003]` 后修正为端到端 1.8x。\n",
  "- `[C-002]` `FALSIFICATION` `REFUTED`：反证 `[S2-004]` 推翻无损压缩假设，结合 `[S2-005]` 修正为混合 Sink 方案。\n",
  "\n### 跨领域同构机制启发（Cross-Domain Transfer）\n",
  "- `[XD-001]` `INFERRED_HYPOTHESIS`：借鉴推荐系统两阶段粗排-精排应对 `[S2-001]` 召回延迟瓶颈。\n",
  "- `[XD-002]` `INFERRED_HYPOTHESIS`：借鉴 OS Working-Set 预取应对 `[S2-001]` `[S2-003]` 换入抖动。\n"
].join("\n");
fs.writeFileSync(path.join(stDeep.outputs_dir, "report.md"), deepReport, "utf8");
// DEEP mode MUST require Claim-Level Citation Precision audit (zr_audit_claims) before PASS!
const vrDeepBeforeAudit = verifyRun(stDeep.run_dir);
assert.equal(vrDeepBeforeAudit.status, "NEEDS_PATCH", "DEEP run without claim audit must be NEEDS_PATCH");
assert.equal(vrDeepBeforeAudit.cite_prec_ok, false);
// Extract claims & verify v1.4 anti-bypass gates:
// (1) Partial submission (only 1 of N claims) MUST stay INCOMPLETE and fail verifyRun!
const extracted = auditClaims(stDeep.run_dir, null, 15);
assert.ok(extracted.total_claims >= 5, "Should extract cited claims from Part I");
assert.ok(extracted.report_sha256 && extracted.report_sha256.length === 64, "claims_audit.json must bind report_sha256");
const partialAudit = auditClaims(stDeep.run_dir, [{ claim_id: extracted.claims[0].claim_id, verdict: "SUPPORTED", reason: "Partial only." }]);
assert.equal(partialAudit.status, "INCOMPLETE", "Evaluating only 1 of N claims must be INCOMPLETE, never PASS");
const vrIncomplete = verifyRun(stDeep.run_dir);
assert.equal(vrIncomplete.status, "NEEDS_PATCH", "INCOMPLETE claim audit must fail verifyRun");
assert.equal(vrIncomplete.cite_prec_ok, false);

// (2) Full submission of ALL extracted claims passes
const verdicts = extracted.claims.map((c) => ({ claim_id: c.claim_id, verdict: "SUPPORTED", reason: "Verified against raw snapshot passages & quote." }));
const audited = auditClaims(stDeep.run_dir, verdicts);
assert.equal(audited.status, "PASS");
assert.equal(audited.cite_precision, 1);

const vrDeep = verifyRun(stDeep.run_dir);
assert.equal(vrDeep.status, "PASS", `DEEP+R1+XDOM+ClaimAudit should PASS, got: ${JSON.stringify(vrDeep.issues)}`);
assert.equal(vrDeep.critic_ok, true);
assert.equal(vrDeep.xdom_ok, true);
assert.equal(vrDeep.cite_prec_ok, true);
const deepHtml = fs.readFileSync(path.join(stDeep.outputs_dir, "report.html"), "utf8");
assert.ok(deepHtml.includes('data-cid="XD-001"'), "HTML should render interactive [XD-001] drawer chip");
assert.ok(deepHtml.includes("CITE_PREC 100%"), "HTML spec header should show CITE_PREC badge");
assert.equal(verifyRunManifest(stDeep.run_dir).ok, true);

// Regression: v1.4 anti-bypass & edge-case checks
const {
  computeEngineRCS,
  extractBracketCitations,
  extractLocalPrivacyFingerprints,
  checkPrivacyLeak,
  extractTopSnapshotPassages,
  PART2_HEADING_LINE_RE
} = await import("../lib/engine/grounding.js");
assert.deepEqual(extractBracketCitations("See [S2-001, S2-002; XD-001] and [S2-003、S2-004]"), ["S2-001", "S2-002", "XD-001", "S2-003", "S2-004"]);
const q1Rcs = computeEngineRCS({ stage: "S2", source: "https://arxiv.org/abs/2601.00001", authority: "ICLR 2026", date: "2026Q1", timeWindow: "2024Q1-2026Q4", relScore: 9.0 });
assert.equal(q1Rcs.breakdown.rec, 10, "2026Q1 date must parse year 2026 (REC=10)");
// No authority double-counting on 3gpp.org
const tgppRcs = computeEngineRCS({ stage: "S4", source: "https://www.3gpp.org/news-events/3gpp-news/6g-rel20", authority: "3GPP Official", date: "2026-03", timeWindow: "2024-2026", relScore: 9.0 });
assert.equal(tgppRcs.breakdown.auth, 9.4, "3gpp.org must NOT double-count '3GPP' authority bonus to 9.8");
// Privacy CamelCase + README + public env allowlist
const privWs = path.join(tmpRoot, "ws_priv_v14");
fs.mkdirSync(privWs, { recursive: true });
fs.writeFileSync(path.join(privWs, "README.md"), "# NebulaRig\nInternal Orion7 project using CUDA_VISIBLE_DEVICES=0 and NebulaRigExporter.\n", "utf8");
fs.writeFileSync(path.join(privWs, "export.py"), "import os\nclass NebulaRigExporter:\n    codename = 'Orion7'\n    gpu = os.environ.get('CUDA_VISIBLE_DEVICES')\n", "utf8");
const privTokens = extractLocalPrivacyFingerprints(privWs, [
  { rel_path: "README.md", size: 120 },
  { rel_path: "export.py", size: 140 }
]);
assert.ok(checkPrivacyLeak("NebulaRig URDF exporter", privTokens).length > 0, "CamelCase README name NebulaRig must be caught");
assert.ok(checkPrivacyLeak("Orion7 rigging pipeline", privTokens).length > 0, "Alphanumeric codename Orion7 must be caught");
assert.ok(checkPrivacyLeak("NebulaRigExporter github", privTokens).length > 0, "CamelCase class NebulaRigExporter must be caught");
assert.equal(checkPrivacyLeak("CUDA_VISIBLE_DEVICES multi gpu training", privTokens).length, 0, "Public env var CUDA_VISIBLE_DEVICES must NOT be false-positived");
// BM25 passage extractor returns most relevant raw passage
const bm25Out = extractTopSnapshotPassages(
  "Intro paragraph about unrelated background weather patterns and ocean tides in winter.\n\nExperiments show KV cache compression cuts latency by 42% on 128k context.\n\nReferences section with author names and affiliations.\n\nAppendix listing boilerplate hyperparameter tables.",
  "KV cache compression latency 42% at 128k context",
  2
);
assert.ok(bm25Out[0].includes("42%"), "BM25 must rank the matching raw snapshot passage #1");

assert.equal(PART2_HEADING_LINE_RE.test("## 6. 6G 产业演进建议与路标"), false, "M1 domain section '产业演进建议' must NOT trigger Part II N-01 violation");
assert.equal(PART2_HEADING_LINE_RE.test("# Part II · 本地项目改造建议"), true, "Single-# Part II heading must still be recognized in M2");
assert.equal(PART2_HEADING_LINE_RE.test("## 本地项目诊断与改造路线"), true, "Project-scoped Part II heading must be recognized in M2");

// (3) Editing report.md after audit MUST trigger STALE claims_audit.json until re-audited!
const edgeReport = deepReport
  .replace("## Part I · 领域调研报告", "## **0. 核心结论（先读）**\n\n##### 细粒度边界说明\n\n| 符号 | 含义 | 来源 |\n| --- | --- | --- |\n| `a|b` 与 x \\| y | 转义竖线与行内代码竖线 | [S2-001, S2-002; XD-001] |\n\n## 5. 产业演进建议\n- 本节讨论开放产业路标，不涉及本地项目 `[S2-003, S2-005]`。")
  .replace("`[S2-003]` `[S2-005]`", "[S2-003, S2-005]");
fs.writeFileSync(path.join(stDeep.outputs_dir, "report.md"), edgeReport, "utf8");
const vrStale = verifyRun(stDeep.run_dir);
assert.equal(vrStale.status, "NEEDS_PATCH", "Editing report.md after claim audit MUST invalidate stale audit");
assert.equal(vrStale.cite_prec_ok, false);
assert.ok(vrStale.issues.some((i) => i.includes("STALE")), "Issue must explicitly flag STALE claim audit");

// Re-audit edited edgeReport and verify PASS
const reExtracted = auditClaims(stDeep.run_dir, null, 15);
const reAudited = auditClaims(stDeep.run_dir, reExtracted.claims.map((c) => ({ claim_id: c.claim_id, verdict: "SUPPORTED", reason: "Re-verified after edit." })));
assert.equal(reAudited.status, "PASS");
const vrFallback = verifyRun(stDeep.run_dir);
assert.equal(vrFallback.status, "PASS", `Edge-case M1 report should PASS after re-audit, got: ${JSON.stringify(vrFallback.issues)}`);
const fallbackHtml = fs.readFileSync(path.join(stDeep.outputs_dir, "report.html"), "utf8");
assert.ok(fallbackHtml.includes('id="part-i-start"'), "content-pane should have fallback part-i-start anchor");
assert.ok(fallbackHtml.includes('href="#part-i-start">Part I · 领域调研</a>'), "topbar must still show Part I jump when H2 omits Part I");
assert.ok(!fallbackHtml.includes('class="nav-tab" href="#5-产业演进建议"'), "M1 domain heading must not appear as Part II nav tab");
assert.ok(fallbackHtml.includes('data-flt-stage="XDOM"'), "Part III filter bar must include XDOM cross-domain stage button");
assert.ok(fallbackHtml.includes('id="card-XD-001"'), "Part III card list must include [XD-001] cross-domain card");
assert.ok(fallbackHtml.includes('<h5 id="细粒度边界说明">'), "H5 heading must render as <h5> instead of raw #####");
assert.ok(fallbackHtml.includes('<code>a|b</code> 与 x | y</td>'), "Escaped \\| and backtick | inside table cell must stay intact");
assert.ok(!fallbackHtml.includes('><strong>0. 核心结论（先读）</strong></a>') && !fallbackHtml.includes('>**0. 核心结论（先读）**</a>'), "TOC must strip raw Markdown ** from heading labels");
assert.ok(fallbackHtml.includes('data-cid="S2-001"') && fallbackHtml.includes('data-cid="S2-002"') && fallbackHtml.includes('data-cid="XD-001"'), "Multi-ID [S2-001, S2-002; XD-001] must expand into clickable chips");
console.log("[7] DEEP R1 + XDOM + Anti-Bypass Claim Audit (INCOMPLETE/STALE/BM25) + v1.4 Adversarial Suite PASS");

fs.rmSync(tmpRoot, { recursive: true, force: true });
console.log(`\n=== ALL ${pkg.name} v${pkg.version} VERIFICATION CHECKS PASSED ===`);
