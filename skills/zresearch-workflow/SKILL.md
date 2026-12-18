---
name: zresearch-workflow
description: Foolproof dual-mode autonomous research workflow (ZR-WF-001 v1.4). Shows a strict read-only 6-setting pre-flight checklist before starting, runs 3-wave parallel subagent research with provenance-verified SHA-256 capture, engine-computed RCS + AUTH >= 5.5 hard gate, strict quote informativeness/splicing & boundary/context metric grounding, CamelCase/frequency P0 privacy blocking, DEEP R1 critic follow-up + optional XDOM cross-domain transfer + hash-bound BM25 Claim Audit (CITE_PREC >= 85%), sentence-level C_COV, optional M2 local project cross-identification (P_VAL = 1.00), and delivers a fixed 3-file spec package.
---

# zResearch Workflow — Agent Execution Runbook (ZR-WF-001 v1.4)

Follow this protocol **strictly in order**. Never ask the user to edit files inside the Skill directory. Let `ENGINE` be the absolute path to `scripts/zr_engine.py` inside this skill folder.

---

## Hard Rules (Never Violate)
1. **Strict Read-Only Pre-Flight Confirmation (`Step 0`)**: Before starting any web search or creating directories, run `preflight`, show the complete 6-core-setting checklist (including any missing-directory warning and 3-wave priority plan) to the user in chat, and wait for confirmation/edits (unless the user explicitly wrote "跳过确认/直接开始").
2. **Execute in 3 Attention Waves (`CORE → SUPPORT → SCAN`)**: Run `Wave 1 (CORE)` first while context is freshest, sync anchors (`A_k`), then `Wave 2 (SUPPORT)`, then `Wave 3 (SCAN)`.
3. **Never Edit Files Inside the Skill Directory**: Confirmed `research.brief.md` and intermediate state are stored inside `<workspace>/.zresearch/run_<id>/`.
4. **No Fabricated Evidence & Offline Fail-Fast**: Every `[S*-###]` citation MUST come from real search results (`RCS >= 5.0`, enforced by `add-evidence`). If your web search tool fails **twice consecutively** or has no network access, **STOP immediately and report the environment block to the user** — never fabricate citations from memory or log gaps for every stage to produce an empty report.
5. **Strict Privacy Wall (`P0`)**: In `M2` mode, never put private local filenames, proprietary parameters, or local code snippets into public web search queries.
6. **Fixed 3-File Unified Delivery**: Inside `<run_dir>/outputs/`, ALWAYS deliver **exactly 3 files**: `report.html`, `report.md`, and `README.md`.
   - `W_MODE == M1` (empty workspace): `report.md` contains **Part I (Domain Research)** ONLY (NO Part II project advisory; Part III appendix is auto-appended by `verify`).
   - `W_MODE == M2` (non-empty workspace): Register `D2` (`add-local-fact`) and `X1` (`add-cross-finding`), then write **Part I + Part II (Bidirectionally Anchored Project Advisory)** in one `report.md` (`verify` checks file existence AND line bounds `P_VAL == 1.00`, plus Part II external citations and certainty tags).

---

## Step 0: Pre-Flight Checklist & Confirmation (Interactive)
If the user hasn't specified a `workspace` directory (may be empty) or a `topic`, ask for them first. Then run strict read-only `preflight`:

```bash
python3 "$ENGINE" preflight --workspace "<path/to/workspace_dir>" --topic "<user topic>"
```
*(Optional flags: `--brief "<path>"`, `--objective "<goal & focus questions>"`, `--stages "S1,S2,..."`, `--weights "S2:CORE,S3:CORE,S5:SCAN"`, `--depth quick|standard|deep`, `--cross-domain` (only with `--depth deep`), `--max-workers 4`.)*

1. Show the **entire confirmation checklist** returned by `preflight` directly to the user in chat (6 core settings: `topic`, `workspace`, `objective`, `depth` + optional `cross_domain`, `max_workers`, and checked tracks with `CORE / SUPPORT / SCAN` tiers).
2. **PAUSE and wait** for the user to reply `"确认"` or give edits (e.g., `"加选 S6/S9，S2/S3/S6 设 CORE，其余 SCAN，深度改为 deep 并开启跨域启发，最大并发改为 2"`).
3. Once confirmed, initialize the run (automatically persists `research.brief.md` in `run_dir`):
   ```bash
   python3 "$ENGINE" init \
     --workspace "<path/to/workspace_dir>" \
     --topic "<confirmed topic>" \
     --objective "<optional confirmed goal & focus questions>" \
     --stages "S1,S2,S3,S4,S5" \
     --weights "<optional overrides e.g. S2:CORE,S3:CORE,S5:SCAN>" \
     --depth "standard" \
     --max-workers 4 \
     --time-window "2024-2026"
   ```
   *(Append `--cross-domain` if `--depth deep` and the user enabled cross-domain analogical transfer.)*

Record `RUN_DIR`, `W_MODE`, `SUBAGENT PLAN`, and each stage's `tier`, `quota`, and `deep_quota` from stdout.

---

## Step 1: 3-Wave Weighted Research (`Wave 1 CORE → Wave 2 SUPPORT → Wave 3 SCAN`)

### Execution Mode: Wave-Level Subagent Fan-Out (Configurable `W_MAX`, Default `4`, Auto Fallback)
Heavy full-text reading floods a single context window. Whenever `depth` is `standard` or `deep`, `max_workers > 1`, **and your host runtime supports spawning subagents**, act as the **Orchestrator** (keep main context clean for synthesis & verification) and follow the `SUBAGENT PLAN` printed by `init`:
- **3 Clean Depth Tiers**: `quick` (fast scan), `standard` (balanced主力), `deep` (deep study + **automatic 1-round `R1` Critic Follow-Up** + optional **`--cross-domain` XDOM horizontal analogical transfer**).
- **Concurrency Cap (`W_MAX = state.max_workers`, default `4`)**: Never keep more than **`W_MAX` subagents running simultaneously** (`1` = explicit single-agent sequential mode). If a wave has `> W_MAX` tasks, run them in sub-batches of `<= W_MAX`.
- **Wave 1 (Parallel `CORE` + `M2` Local Scan, `<= W_MAX` concurrent)**:
  - Spawn **1 worker subagent per `CORE` track** in parallel. Pass `$ENGINE`, `$RUN_DIR`, and its stage code (e.g., `S2`). Each worker runs `stage-guide`, searches, opens full texts inside its own isolated context, saves cards via `add-evidence` (safe under `fcntl.flock` + atomic writes), and returns **only** a short status summary (never paste raw web/PDF dumps back to the orchestrator).
  - If `W_MODE == M2`, spawn **1 read-only `D2` Local Profiler subagent** in parallel with Wave 1 to run Step 2.1–2.2 (`inspect-local` + `add-local-fact`).
  - **Anchor Sync Barrier**: Wait for Wave 1 workers to complete before launching Wave 2 so newly extracted anchors (`A_k`) are persisted in `anchors.json`.
- **Wave 2 (`SUPPORT`, after Wave 1 finishes)**:
  - `deep`: Spawn **1 worker per `SUPPORT` track** (`<= W_MAX` concurrent).
  - `standard`: Spawn **1 shared `SUPPORT` worker** covering all `SUPPORT` tracks with synced `A_k` anchors.
- **Wave 3 (`SCAN`, lightweight)**:
  - Run directly in the main agent (1 quick high-signal query per `SCAN` track — no per-track subagent spawn).
- **Wave 4 (`DEEP` Depth ONLY — `R1` Critic Follow-Up + Optional `XDOM` Cross-Domain Transfer)**:
  - **`R1` Critic Follow-Up (Automatic whenever `depth == deep`)**:
    1. After Waves 1–3 (and `D2/X1` in `M2`), identify **2–4** sharpest second-order tensions (`CONTRADICTION`, `FALSIFICATION`, `BLIND_SPOT`, or `M2_MIGRATION` for P0 recommendations) and register via `python3 "$ENGINE" log-critique --run "$RUN_DIR" ...`.
    2. Execute focused re-search to collect **3–6 high-precision follow-up evidence cards** (`add-evidence --follow-up-id C-001 ...`), then resolve verdicts (`CONFIRMED` / `REVISED` / `REFUTED`) via `log-critique --id C-001 --verdict REVISED --resolution "..." --followup-ev-ids "S2-013"`.
  - **`XDOM` Cross-Domain Analogical Transfer (ONLY when `depth == deep` AND `--cross-domain` enabled)**:
    1. Abstract **2–3 fundamental bottlenecks** from primary D1 evidence (never unfocused parallel searching), map to **2–3 structurally isomorphic adjacent domains** (using `--cross-domain-hints` if provided, e.g., vision models, recommender systems, OS scheduling).
    2. Open real primary sources and register `>= 2` cards via `python3 "$ENGINE" add-cross-domain --run "$RUN_DIR" ...` with all 5 anti-handwaving fields (`primary_ev_ids`, `quote`, `isomorphic_mapping`, `transfer_hypothesis`, `mismatch_bounds`). Auto-tagged `INFERRED_HYPOTHESIS`.
- **Graceful Fallback**: If the host has **no subagent tool**, `max_workers == 1`, or `depth == quick`, execute waves sequentially in the main agent using the exact same CLI commands.

### Per-Stage Execution Protocol (Run by Worker Subagent or Main Agent)
For **each** stage `S_k`:
1. Print effort budget, `OBJECTIVE`, accumulated anchors `A_{k-1}`, and topic-matched `[T1]`/`[T2]` authoritative seed URLs:
   ```bash
   python3 "$ENGINE" stage-guide --run "$RUN_DIR" --stage S2
   ```
2. Formulate public search queries using `TOPIC` + `OBJECTIVE` + `A_{k-1}` + curated seeds from `stage-guide` (**starting hints only, NOT a whitelist** — actively discover high-authority primary/official sources beyond the seed directory):
   - **`M1` (empty workspace)**: Skip `log-query` (no local files to leak).
   - **`M2` (non-empty workspace)**: Batch-check the stage's planned queries **once** via `log-query`:
     ```bash
     python3 "$ENGINE" log-query --run "$RUN_DIR" --stage S2 --queries "<q1>;;<q2>;;<q3>"
     ```
3. **Two-Pass Collection & Depth-Gated Deep-Reading (`Q_k / D_k` Matrix)**:
   - **Pass A (Search & Screen)**: Search broadly (both seed domains and newly discovered primary sites), score every candidate objectively by `RCS = α·REL + β·AUTH + γ·REC` (`>= 5.0` gate), and pick top candidates.
   - **Pass B (Deep-Read Full Text when `deep_quota > 0`)**:
     - `quick`: `CORE` `>= 4` (`>= 1` deep), `SUPPORT` `>= 2` (`0` deep), `SCAN` `>= 1` (`0` deep).
     - `standard` (default): `CORE` `>= 8` (`>= 4` deep), `SUPPORT` `>= 3` (`>= 1` deep), `SCAN` `>= 1` (`0` deep).
     - `deep`: `CORE` `>= 12` (`>= 6` deep + 1 citation/follow-up check on Top-1 anchor), `SUPPORT` `>= 5` (`>= 2` deep), `SCAN` `>= 2` (`0` deep).
   - **How to open & snapshot full sources (`capture` — REQUIRED for `DEEP` cards)**:
     ```bash
     # Option A (engine_fetch): fetch URL directly (stores SHA-256 snapshot + section index + P0 privacy guard)
     python3 "$ENGINE" capture --run "$RUN_DIR" --url "<URL>" --start 1 --end 180
     # Option B (host_tool): ingest a file fetched by your host's browser/web-fetch tool (trusted for DEEP)
     python3 "$ENGINE" capture --run "$RUN_DIR" --url "<URL>" --file "<fetched.html>"
     # Note: --stdin and inline --raw-text are tagged provenance='agent_supplied' and can ONLY ground SNIPPET cards.
     # Read targeted section lines from an existing snapshot (> 45 KB docs):
     python3 "$ENGINE" capture --run "$RUN_DIR" --snapshot-sha256 "<64-hex>" --start 210 --end 390
     ```
   - **Save into `D1` (Engine `RCS` + `AUTH >= 5.5`, Strict Quote Grounding `Q_GRD >= 0.90`, Provenance-Bound `DEEP` + Boundary/Context Metric Check)**:
     - Pass `--rel-score` (`1–10`, plus optional `--rel-reason`), `--date`, and `--authority`; the engine **deterministically computes `RCS = 0.45·REL + 0.35·AUTH + 0.20·REC >= 5.0` AND enforces `AUTH >= 5.5` outside `S9`** (no authority double-counting; canonical URL dedup for `arxiv:`/`doi:`/`github:`).
     - Copy `--quote` **verbatim** from the captured snapshot (informative length: `>= 20` CJK chars or `>= 40` EN chars + `>= 5` words; ellipsis `...` segments must stay in document order within `<= 2000` chars). Every `DEEP` card MUST bind a trusted **`engine_fetch` / `host_tool`** snapshot meeting stage-aware size gates (`S2–S6 >= 2000B`, `S1/S7–S9 >= 800B`), and concrete numbers in `--key-metrics` are verified with numeric-boundary & local-context co-occurrence (`100%` when `<= 3` numbers, `>= 80%` when `> 3`).
     - *(Privacy scope note: in standalone Skill mode, `zr_engine.py` cannot intercept the host IDE's built-in web search tool at the network layer — you MUST call `log-query` before every M2 public search so P0 blocking & audit remain effective.)*
     ```bash
     python3 "$ENGINE" add-evidence --run "$RUN_DIR" \
       --stage S2 \
       --title "<exact title>" \
       --source "<URL, DOI, Repo, or Spec ID>" \
       --date "<YYYY-MM or YYYY>" \
       --authority "<source authority>" \
       --rel-score 9.0 \
       --quote "<verbatim key fact or excerpt copied from captured snapshot>" \
       --snapshot-sha256 "<64-hex sha256 from capture>" \
       --summary "<1-sentence synthesis>" \
       --method-details "<core mechanism, architecture, standard clause, or Claim 1 scope>" \
       --key-metrics "<concrete benchmark numbers from snapshot, or 'N/A - 定性原文'>" \
       --limitations "<explicit limitations, assumptions, failure modes, or license/SLA bounds>" \
       --anchors "Anchor1, Anchor2"
     ```
   - **Paywall / Anti-Bot Graceful Degradation**: If a full source is genuinely blocked by a paywall or anti-bot gate, omit the 3 deep slots and pass `--degraded-reason "<e.g., IEEE paywall - abstract only>"` (or call `log-gap` if the whole stage lacks accessible sources). `verify` accepts documented degradations and lists them in Part III's human checklist.

---

## Step 2: Local Profiling & Cross-ID (`D2 + X1` — ONLY IF `W_MODE == M2`)
> **If `W_MODE == M1`, SKIP Step 2 completely and jump to Step 3.**
> *(If a parallel `D2` Local Profiler subagent already completed steps 1–2 during Wave 1, verify `D2` facts via `status` and jump straight to step 3.)*

1. Inspect workspace inventory and key local files with line numbers:
   ```bash
   python3 "$ENGINE" inspect-local --run "$RUN_DIR"
   python3 "$ENGINE" inspect-local --run "$RUN_DIR" --file "<rel_path>" --start 1 --end 120
   ```
2. Register path-verified local facts into `D2` (single or batch via `--json-file` / `--stdin`):
   ```bash
   python3 "$ENGINE" add-local-fact --run "$RUN_DIR" \
     --file "<rel_path>" --lines "12-28" --category "arch" --summary "<factual observation>"
   ```
3. Cross-identify `D1 ⊗ D2` across `GAP`, `CONFLICT`, `OPPORTUNITY`, `RISK` and register into `X1` (single or batch via `--json-file` / `--stdin`):
   ```bash
   python3 "$ENGINE" add-cross-finding --run "$RUN_DIR" \
     --type GAP --priority P0 \
     --ext-ids "S2-001,S3-001" --local-ids "L-001" \
     --tier LAB_CHECK_REQUIRED \
     --finding "<gap/conflict/opportunity/risk>" \
     --action "<concrete adjustment>" \
     --verify-step "<validation test>"
   ```

---

## Step 3: Export Analytical Synthesis Packet & Draft Unified `report.md`
1. Export context (stages pre-sorted by priority, plus **Must-Synthesize DEEP Cards Checklist**, **Cross-Stage Anchor Overlap Map**, and in `M2` ready-to-paste `D2` & `X1` Markdown tables):
   ```bash
   python3 "$ENGINE" export-context --run "$RUN_DIR"
   ```
2. Read `$RUN_DIR/synthesis_context.md` thoroughly (including every `DEEP` card's `Method / Key Metrics / Limitations` and the Cross-Stage Anchor Overlap Map).
3. Write the **single unified Markdown report** at **`$RUN_DIR/outputs/report.md`** following `templates/report.template.md`:
   - **Anti-Shallow Synthesis Rules for Part I**:
     - Organize by **technical taxonomy & core routes** rather than mechanically recapping stage-by-stage or card-by-card.
     - Unpack concrete mechanisms, architecture choices, real benchmark numbers (with metric/dataset comparability caveats), engineering/license caveats, and failure modes extracted from `DEEP` cards (`verify` enforces **`D_UTIL >= 80%`** of `DEEP` cards cited in Part I, plus `C_COV >= 65%` and comparison/decision tables in `standard`/`deep`).
     - Use the **Cross-Stage Anchor Overlap Map** to triangulate across sources (e.g., paper claims vs OSS implementation/dependency traps vs standards/patents/industry adoption).
     - Allocate depth by priority (`CORE` = deep mechanism dissection + quantitative comparison tables; `SUPPORT` = cross-source triangulation; `SCAN` = 2–3 high-signal bullets).
     - Include a concrete **Decision Matrix** mapping real engineering scenarios/constraints to recommended routes & pitfalls.
   - **If `W_MODE == M1`**: Write **Part I ONLY**. Do NOT include Part II or any `[LOCAL:...]` references.
   - **If `W_MODE == M2`**: Write **Part I + Part II (`## Part II · 项目演进与调整建议`)** in the same file — reuse the verified `D2` and `X1` tables from `synthesis_context.md` directly to avoid line-number typos, and expand each suggestion with `[S*-###]`, `[LOCAL:rel/path:Lstart-Lend]`, and certainty tags (`VERIFIED_FACT`, `INFERRED_HYPOTHESIS`, `LAB_CHECK_REQUIRED`).
   - Do **NOT** manually transcribe the full evidence index or write raw HTML — Step 4 appends Part III automatically and renders `report.html` + `README.md`.

---

## Step 4: Independent Claim Audit, Verify & Auto-Build Fixed 3-File Package (`V1 + L1`)
- **In `DEEP` mode (mandatory before `verify` PASS; optional in `STANDARD`)**: Run independent Claim-Level Citation Precision audit:
  ```bash
  python3 "$ENGINE" audit-claims --run "$RUN_DIR"
  # Spawn a fresh-context read-only Verifier subagent to grade each (claim, cited_cards) pair as SUPPORTED | PARTIAL | UNSUPPORTED
  python3 "$ENGINE" audit-claims --run "$RUN_DIR" --verdicts-file "<verdicts.json>"
  ```
- Then run `verify`:
```bash
python3 "$ENGINE" verify --run "$RUN_DIR"
```

`verify` deterministically:
1. Checks **Quote Grounding (`Q_GRD == 100%` with informativeness & ellipsis span/order)**, **provenance-bound `DEEP` cards (`engine_fetch`/`host_tool`, `S2–S6 >= 2000B`, `S1/S7–S9 >= 800B`)** + boundary/context numeric grounding, **sentence-level `C_COV >= 65%`**, weighted stage quotas (`Q_k`), deep-read quotas (`D_k`), **Part I deep-card utilization (`D_UTIL >= 80%`)**, **hash-bound full-evaluation BM25 `CITE_PREC >= 85%` (0 `UNSUPPORTED` in `DEEP`, detects `STALE`/`INCOMPLETE`)**, depth-calibrated block/table richness, citation validity (`[S*-###]` & `[XD-###]`), `M1/M2` structural compliance, `P_VAL == 1.00`, **blocking `P0` privacy (Snake + CamelCase + README + frequency-ranked + public-env allowlist)**, and (`depth == deep`) **`R1` Critic Follow-Up** + (opt-in `cross_domain`) **`XDOM` Cross-Domain Transfer**.
2. Idempotently appends cleaned **Part III (证据原文库 + 待人工核验清单)** to `outputs/report.md`.
3. Renders the unified monochrome engineering spec-sheet **`outputs/report.html`** (hover-tooltip weight allocation bar, sticky TOC, Part I/II/III jump bar, interactive `[S*-###]` & `[XD-###]` quote/deep-note/transfer drawer, filterable Part III evidence index & spec cards, print CSS).
4. Generates **`outputs/README.md`** (executive summary, priority/quota table, `V1` verification scorecard).
5. Ensures `outputs/` contains **strictly 3 files**: `README.md`, `report.md`, `report.html`.

- If exit code is `2` (`NEEDS_PATCH`), fix every numbered issue (`L1` loop) and re-run `verify` (up to `max_loops`).
- If exit code is `0` (`PASS`), proceed to Step 5.

---

## Step 5: Deliver Fixed 3-File Summary
Report the 3 deliverable file paths in `$RUN_DIR/outputs/`:
- **`report.html`** (recommended browser view / PDF export)
- **`report.md`** (unified Markdown source)
- **`README.md`** (priority/quota summary & verification scorecard)
Along with `W_MODE`, `C_COV`, `D_k` deep-read achievement, `P_VAL`, and top human verification items.
