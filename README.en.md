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
  <a href="https://w-jial03.github.io/zResearch/en/"><strong>Product Page</strong></a>
  · <a href="https://w-jial03.github.io/zResearch/preview.html">Interactive UI Preview</a>
  · <a href="https://github.com/w-jial03/zResearch/releases">Releases</a>
  · <a href="README.md">简体中文</a>
</p>

</div>

---

**zResearch** (workflow `ZR-WF-001`) is a **verifiable autonomous research and local-project cross-identification engine** for **DeepSeek Harness (DSH)**.

Typical AI search stitches snippets into confident prose. **zResearch captures every source into a content-addressed SHA-256 snapshot first, enforces computable grounding and citation gates on every quote, metric, and local code line, fails loudly if gates are missed, and seals the final deliverables with a tamper-evident manifest.**

> This is an unofficial community project. It is not affiliated with or endorsed by DeepSeek.

## Workbench & Deliverable Preview

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/workbench-setup.png" alt="Pre-Flight 6-setting setup and 3-wave weighting" width="100%">
      <br><sub><b>Setup &amp; Launch</b>: read-only 6-setting Pre-Flight, 3-tier stage weighting, and automatic M1/M2 routing</sub>
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/workbench-progress.png" alt="Wave progress, KPI gates, and SHA-256 manifest audit" width="100%">
      <br><sub><b>Wave Progress &amp; Audit</b>: live C_COV / D_UTIL / P_VAL tracking and offline SHA-256 manifest checks</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/sealed-report.png" alt="Interactive engineering spec sheet with evidence drawer" width="100%">
      <br><sub><b>Interactive Spec Sheet</b>: click any <code>[S2-001]</code> badge to inspect verbatim quotes, metrics, and snapshot hash</sub>
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/workbench-dark.png" alt="Native dark theme and DEEP Wave 4 scheduling" width="100%">
      <br><sub><b>Native Light &amp; Dark UI</b>: 100% inherits DSH <code>--dsw-*</code> tokens with automatic DEEP R1 critic follow-up</sub>
    </td>
  </tr>
</table>

---

## Why zResearch?

| Common AI Research Failure | zResearch Engineering Guarantee |
| --- | --- |
| **Hallucinated citations & numbers** | Full pages are stored as **SHA-256 snapshots**; quotes require `Q_GRD ≥ 90%` verbatim match and metrics require numeric-boundary + local-context co-occurrence |
| **Low-trust blogs polluting conclusions** | Built-in **466 cross-domain authoritative starter seeds**, engine-computed `RCS` with an independent `AUTH ≥ 5.5` gate, and canonical URL deduplication |
| **Deep reads ignored during synthesis** | Enforces deep-read utilization `D_UTIL ≥ 80%` and citation coverage `C_COV ≥ 65%` |
| **Unchallenged DEEP conclusions** | `DEEP` runs auto-schedule **R1 critic follow-up**, optional **XDOM cross-domain transfer**, and hash-bound BM25 **Claim Audit** (`CITE_PREC ≥ 85%`) |
| **Generic advice disconnected from code** | Pointing to a local repo activates **M2 cross-identification** behind a **P0 privacy firewall**, validating every cited local line (`P_VAL = 1.00`) |

---

## Quick Start

### Option 1: DSH Native Plugin (Recommended · Zero Dependencies)

Install from **DSH Plugin Market**, or add the Release package via CLI:

```bash
dsh plugin --profile web add https://github.com/w-jial03/zResearch/releases/latest/download/zresearch.tgz
dsh web
```

> Automatically mounts **15 native `zr_*` tools**, the bundled **`zresearch` Skill**, and **4 native Web UI slots** — zero manual config.
> Once published on npm, you can also run `dsh plugin --profile web add zresearch`.

<details>
<summary>Local development from source</summary>

```bash
cd packages/zresearch
npm test
npm run build
dsh plugin --profile web add .
dsh web
```

</details>

### Option 2: Portable Agent Skill (DSH-Free)

Copy [`skills/zresearch-workflow/`](skills/zresearch-workflow/SKILL.md) into any Skill-capable agent runtime. Requires only Python 3.6+ with zero third-party packages.

---

## Dual Operating Modes

| Mode | Trigger | Reads Local Files | Deliverables (Fixed 3-File Package + Seal) |
| --- | --- | --- | --- |
| **M1 · Domain Research** | Empty workspace field or empty directory | **No** | Part I Domain Report + Part III Evidence Appendix + `manifest.json` |
| **M2 · Project Cross-ID** | Non-empty local project path | **Yes** (P0 privacy wall) | Part I + **Part II Project Recommendations** + Part III + `manifest.json` |

---

## Computable Verification Gates

| Gate | Definition | Threshold |
| --- | --- | --- |
| **`RCS` / `AUTH`** | `0.45·REL + 0.35·AUTH + 0.20·REC` (deterministic) | `AUTH ≥ 5.5` and `RCS ≥ 5.0` |
| **`Q_GRD`** | Verbatim quote match against SHA-256 snapshot + metric context | `≥ 90%` |
| **`D_UTIL`** | Cited DEEP cards / total DEEP cards | `≥ 80%` |
| **`C_COV`** | Substantive sentences backed by evidence citations | `≥ 65%` |
| **`CITE_PREC`** | `(SUPPORTED + 0.5×PARTIAL) / audited claims` (auto-stales on edit) | `≥ 85%` & `0 UNSUPPORTED` (DEEP) |
| **`P_VAL`** | Local file existence and real line-range validation | `1.00` (M2) |

See the [System Plan](docs/assets/system-plan.svg), [Stage Operator](docs/assets/stage-operator.svg), and [Plugin README](packages/zresearch/README.md).

---

## Security & Privacy

- **M1 never scans local files.** **M2 runs content-level P0 privacy checks** before outbound queries and fetches to block private filenames, `CamelCase` identifiers, internal domains, and secret patterns.
- `.zresearch/` may contain local paths and captured web snapshots — **do not commit it to Git** or share it untrusted.
- Report vulnerabilities privately per [`SECURITY.md`](SECURITY.md).

---

## Repository Layout & Verification

```text
zResearch/
├── packages/zresearch/        # Native DSH plugin (0 deps, 15 tools, 4 UI slots)
├── skills/zresearch-workflow/ # Portable Python 3.6+ Agent Skill
├── docs/                      # Product page, blueprints, release checklist
└── .github/workflows/         # CI and release automation
```

```bash
npm test            # Engine, snapshot tamper detection, HTTP routes, UI slots
npm run build       # Rebuild packages/zresearch/lib/client.js
npm run build:preview
```

Verified on DSH `0.3.0-rc.2` · Node `20 / 24` · Python `3.6+`.

## License & Contributing

Apache License 2.0 ([`LICENSE`](LICENSE)). Issues and PRs welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md).
