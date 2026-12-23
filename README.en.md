<div align="center">

<a href="https://w-jial03.github.io/zResearch/en/">
  <img src="docs/assets/readme-banner.en.svg" alt="zResearch — Verifiable Autonomous Research, Grounded in Evidence" width="100%">
</a>

<br>

<p>
  <a href="https://github.com/w-jial03/zResearch/releases">
    <img alt="Latest release" src="https://img.shields.io/github/v/release/w-jial03/zResearch?style=flat-square&amp;color=007dff&amp;sort=semver">
  </a>
  <a href="https://github.com/w-jial03/zResearch/actions/workflows/ci.yml">
    <img alt="CI" src="https://img.shields.io/github/actions/workflow/status/w-jial03/zResearch/ci.yml?branch=main&amp;style=flat-square">
  </a>
  <img alt="Zero Dependencies" src="https://img.shields.io/badge/dependencies-0-0088ff?style=flat-square">
  <a href="LICENSE">
    <img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-0ea5e9?style=flat-square">
  </a>
</p>

<p>
  <a href="https://w-jial03.github.io/zResearch/en/"><strong>Architecture &amp; Algorithm Ledger</strong></a>
  · <a href="https://github.com/w-jial03/zResearch/releases">Releases</a>
  · <a href="README.md">简体中文</a>
</p>

</div>

---

**zResearch** (workflow spec `ZR-WF-001`) is a **verifiable autonomous research, evidence-audit, and local-project cross-identification engine**, shipped with zero external dependencies as both a native DeepSeek Harness plugin and a portable Agent Skill.

Conventional AI search stitches web snippets into confident prose. **zResearch reframes autonomous research as a deterministic, anti-bypass verification pipeline: every fetched document is persisted as a content-addressed SHA-256 snapshot, filtered by deterministic credibility gates, verified for verbatim quote and numeric-boundary grounding, challenged via R1 critic follow-up and hash-bound BM25 claim auditing, shielded by a P0 content privacy firewall, and sealed with a tamper-evident manifest only after passing V1 gates.**

> This is an unofficial community project. It is not affiliated with or endorsed by DeepSeek.

## System Architecture

<p align="center">
  <a href="docs/assets/system-plan.svg">
    <img src="docs/assets/system-plan.svg" alt="zResearch ZR-WF-001 System Architecture Plan" width="100%">
  </a>
</p>

---

## Core Algorithms & Anti-Bypass Guarantees

### 1. Three-Wave Weighted Attention Scheduling (`CORE → SUPPORT → SCAN`)
- Partitions domain investigation across nine evidence tracks (`S1–S9`: papers, OSS engineering, standards, patents, benchmarks, product specs, regulations, practitioner postmortems, and industry news) seeded by **466 cross-domain authoritative R0 sources**.
- Allocates weighted evidence quotas (`Q_k`) and deep-read quotas (`D_k`) across `CORE (3x) / SUPPORT (2x) / SCAN (1x)` tiers in three concurrent waves, compiling a normalized cross-stage entity anchor graph (`A_k`).

### 2. Deterministic Credibility Scoring & Canonical URL Dedup (`RCS` / `AUTH`)
- Computes credibility deterministically in the engine to prevent self-graded inflation and authority double-counting:
  `RCS = 0.45 · REL + 0.35 · AUTH + 0.20 · REC`
- Enforces an independent **`AUTH ≥ 5.5`** hard gate alongside **`RCS ≥ 5.0`** so high relevance cannot bypass low-trust sources, and canonicalizes mirror URLs (such as arXiv `/abs/`, `/html/`, and version suffixes).

### 3. Provenance-Bound Snapshots & Quote/Metric Boundary Grounding (`Q_GRD ≥ 90%`)
- **Immutable Snapshots & Provenance**: Captured pages are stored as `snapshots/<sha256>.txt` tagged with explicit `provenance` (`engine_fetch`, `host_tool`, `agent_supplied`). DEEP cards require trusted capture and stage-aware byte floors (`S2–S6 ≥ 2000B`, `S1/S7–S9 ≥ 800B`); inline agent text is capped at `SNIPPET`.
- **Quote Grounding**: Enforces informativeness thresholds, ellipsis fragment ordering, and ≤2000-character span bounds against the raw snapshot to reject paraphrases and stitched quotes.
- **Metric Boundary Grounding**: Verifies quantitative claims via numeric-boundary regexes and local context co-occurrence (100% match for ≤3 numbers, ≥80% for >3), blocking substring spoofing (e.g., matching `8.3%` inside `58.3%`) and cross-context number grafting.

### 4. DEEP Critic Follow-Up (R1), Cross-Domain Transfer (XDOM) & Hash-Bound BM25 Claim Audit
- **R1 Critic Follow-Up**: Automatically probes contradictions and falsification targets in `DEEP` runs (≥2 critique targets, ≥3 supplementary cards) with explicit `REVISED` / `REFUTED` / `CONFIRMED` verdicts.
- **XDOM Cross-Domain Transfer**: Optional in `DEEP` mode; requires explicit isomorphic mapping, transfer hypothesis, and failure boundaries (`mismatch_bounds`), tagged as `INFERRED_HYPOTHESIS`.
- **Hash-Bound BM25 Claim Audit (`CITE_PREC ≥ 85%`)**: Samples cited claims deterministically from `report_sha256`, retrieves top raw snapshot passages via **BM25** for an independent-context Verifier, requires full evaluation with `0 UNSUPPORTED`, automatically marks edits `STALE`, and blocks partial submissions as `INCOMPLETE`.

### 5. M2 Cross-Identification (`X1 = D1 ⊗ D2`) & P0 Content Privacy Firewall
- **Dual-Mode Routing**: Empty workspace selects **M1** (zero local file scanning); a local repo path activates **M2**, constructing a local asset profile `D2` and bidirectional matrix `X1 = D1 ⊗ D2` with **`P_VAL = 1.00`** verification of real local files and line bounds.
- **P0 Privacy Fingerprinting**: Extracts private filenames, `CamelCase` symbols, README project identifiers, and frequency-ranked proprietary terms (with a public env-var allowlist) to block sensitive identifiers, internal domains, and secret patterns prior to outbound queries or fetches.

---

## Computable V1 Sealing Gates

| Metric | Formal Definition & Anti-Bypass Rule | Hard Gate |
| --- | --- | --- |
| **`RCS` / `AUTH`** | `0.45·REL + 0.35·AUTH + 0.20·REC` (deterministic + canonical dedup) | `AUTH ≥ 5.5` and `RCS ≥ 5.0` |
| **`Q_GRD`** | Verbatim snapshot quote grounding + numeric-boundary context match | `≥ 90%` |
| **`D_UTIL`** | Cited DEEP cards / total DEEP cards | `≥ 80%` |
| **`C_COV`** | Substantive sentences backed by valid citations | `≥ 65%` |
| **`CITE_PREC`** | `(SUPPORTED + 0.5×PARTIAL) / audited claims` (BM25 raw passages + `STALE` on edit) | `≥ 85%` & `0 UNSUPPORTED` (DEEP) |
| **`X1 · P_VAL`** | Local file existence and real line-range verification | `1.00` (M2) |
| **`manifest.json`** | SHA-256 cryptographic seal over all 3 deliverables & snapshots | Offline single-byte tamper detection |

<details>
<summary>View Stage Operator Blueprint (Plate II) & Auditable Deliverable Samples</summary>

<p align="center">
  <img src="docs/assets/stage-operator.svg" alt="zResearch Stage Operator Blueprint" width="100%">
</p>

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/sealed-report.png" alt="SHA-256 sealed engineering spec sheet with evidence drawer" width="100%">
      <br><sub><b>Traceable Spec Sheet</b>: inspect verbatim quotes, deep-read metrics, limitations, and SHA-256 hashes per citation</sub>
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/workbench-progress.png" alt="Three-wave quota progress and V1 gate audit" width="100%">
      <br><sub><b>V1 Gate &amp; Manifest Audit</b>: real-time tracking of C_COV / D_UTIL / P_VAL and cryptographic seal integrity</sub>
    </td>
  </tr>
</table>

</details>

---

## Delivery Forms & Quick Start

| Form | Entry Point | Dependencies | Target Runtime |
| --- | --- | --- | --- |
| **Native DSH Plugin** | [`packages/zresearch`](packages/zresearch/README.md) | 0 external deps (Node ≥ 20) | 15 native `zr_*` operators inside DeepSeek Harness |
| **Portable Agent Skill** | [`skills/zresearch-workflow`](skills/zresearch-workflow/SKILL.md) | 0 external deps (Python 3.6+) | Any Skill-capable agent runtime |

### Install DSH Plugin

```bash
dsh plugin --profile web add https://github.com/w-jial03/zResearch/releases/latest/download/zresearch.tgz
dsh web
```

<details>
<summary>Local development & verification</summary>

```bash
npm test
npm run build
cd packages/zresearch && dsh plugin --profile web add .
```

</details>

---

## Security, Privacy & Layout

- **M1 never reads local files.** **M2 applies P0 content-level privacy filtering** before outbound queries and fetches (complementary to host permission and network policies).
- `.zresearch/` may contain local paths and captured web snapshots — **never commit it to Git**. Follow [`SECURITY.md`](SECURITY.md) for vulnerability reports.

```text
zResearch/
├── packages/zresearch/        # Native DSH plugin (15 deterministic operators & audit engine)
├── skills/zresearch-workflow/ # Zero-dependency Python 3.6+ Agent Skill
├── docs/                      # Architecture site, engineering blueprints & release checklist
└── .github/workflows/         # CI verification & automated Releases
```

Verified on DSH `0.3.0-rc.2` · Node `20 / 24` · Python `3.6+` · Apache License 2.0 ([`LICENSE`](LICENSE)). Contributions welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md).
