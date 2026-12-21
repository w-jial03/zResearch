<div align="center">

<a href="https://w-jial03.github.io/zResearch/en/">
  <img src="docs/assets/readme-banner.en.svg" alt="zResearch — verifiable research, grounded in evidence" width="100%">
</a>

<p>
  <a href="https://github.com/w-jial03/zResearch/releases">
    <img alt="Latest release" src="https://img.shields.io/github/v/release/w-jial03/zResearch?style=flat-square&amp;sort=semver">
  </a>
  <a href="https://github.com/w-jial03/zResearch/actions/workflows/ci.yml">
    <img alt="CI" src="https://img.shields.io/github/actions/workflow/status/w-jial03/zResearch/ci.yml?branch=main&amp;style=flat-square">
  </a>
  <a href="LICENSE">
    <img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square">
  </a>
</p>

<p>
  <a href="https://w-jial03.github.io/zResearch/en/">Product page</a>
  · <a href="https://github.com/w-jial03/zResearch/releases">Releases</a>
  · <a href="CHANGELOG.md">Changelog</a>
  · <a href="README.md">简体中文</a>
</p>

</div>

---

A verifiable autonomous research engine with local-project cross-identification. Workflow ID **ZR-WF-001**, current version **1.4.1**.

> This is an unofficial community project. It is not affiliated with or endorsed by DeepSeek. DeepSeek Harness is currently supported as a host runtime.

## Two delivery forms

| Form | Location | Use case | Entry point |
| --- | --- | --- | --- |
| Native DSH plugin | [`packages/zresearch`](packages/zresearch/README.md) | Use native `zr_*` tools and the web workbench directly inside DeepSeek Harness | Install the offline `.tgz` package |
| Portable Agent Skill | [`skills/zresearch-workflow`](skills/zresearch-workflow/SKILL.md) | Any agent runtime that supports Skills and sub-agents; no third-party dependencies | Read `SKILL.md` |

Both forms share the same ZR-WF-001 methodology and 466 cross-domain starter sources, but have different entry points:

- The DSH plugin exposes native tools and is recommended for DeepSeek Harness users.
- The portable Skill uses a Python 3.6+ local CLI and is suitable for agents outside DSH.

## Quick start

### DSH plugin

Download the offline package from GitHub Releases, or build it from source with `npm pack`:

[Download v1.4.1](https://github.com/w-jial03/zResearch/releases/download/v1.4.1/zresearch-1.4.1.tgz) · [All releases](https://github.com/w-jial03/zResearch/releases)

```bash
dsh plugin --profile web add ./zresearch-1.4.1.tgz
dsh web
```

The offline package includes `cordis.patch.yml` and the built `lib/`. Once npm publication is available, you can use `dsh plugin --profile web add zresearch`; the Release package is currently recommended.

For local development from source:

```bash
cd packages/zresearch
npm test
npm run build
dsh plugin --profile web add .
dsh web
```

### Portable Skill

Copy `skills/zresearch-workflow/` into your agent's skills directory, or let the agent read its `SKILL.md` directly. The Skill does not depend on DSH and requires only Python 3.6+ and a working retrieval capability.

> Every run starts with a strictly read-only, six-item Pre-Flight checklist. Only after confirmation is `.zresearch/run_<id>/` created and research started. Check the workspace mode before confirming: an empty directory selects M1 domain research; a non-empty project directory selects M2 local-project cross-identification.

## Two operating modes

| Mode | Trigger | Reads local files? | Output |
| --- | --- | --- | --- |
| **M1** | Leave the workspace empty, or point it at an empty directory | No | Part I domain research + Part III evidence appendix |
| **M2** | Point the workspace at a non-empty project directory | Yes, after a P0 privacy check | Part I + Part II project evolution recommendations + Part III evidence appendix |

## Compatibility

| Component | Verified environment | Notes |
| --- | --- | --- |
| DSH plugin | DSH `0.3.0-rc.2`, Node `24.13.1` | `package.json` declares `engines.dsh: ^0.3.0-rc.2` |
| Python Skill | Python `3.6.8` | No third-party dependencies |
| Core tests | Plugin `npm test`; Skill `preflight` | Both run locally without external model calls |

The DSH runtime will continue to evolve. After upgrading DSH, run the plugin tests first, then update `engines.dsh` and this compatibility table.

## Core capabilities

- Three-wave weighted research: `CORE → SUPPORT → SCAN`, with a configurable concurrency ceiling.
- Provenance-bound snapshots: captured full text is stored as SHA-256 snapshots, and every quote must match the snapshot text.
- Strict quote and metric grounding: quote grounding, numeric boundaries, and local-context checks.
- DEEP enhancements: automatic R1 critic follow-up, optional XDOM cross-domain mechanism transfer, and an independent Claim Audit.
- M2 local-project cross-identification: filename and content-level P0 privacy walls, with line-bounded local fact validation.
- Computable sealing gates: RCS / AUTH, Q_GRD, D_UTIL, C_COV, CITE_PREC, and X1 P_VAL are all evaluated explicitly in V1.
- Fixed three-file delivery: `report.html`, `report.md`, and `README.md`, sealed with `manifest.json`.

See the [plugin README](packages/zresearch/README.md) and the [Skill protocol](skills/zresearch-workflow/SKILL.md) for details. The detailed component documentation is currently available in Chinese.

## Design and algorithms

Two design plates redrawn from the archived engineering blueprint:

- [System plan](docs/assets/system-plan.svg): inputs, Pre-Flight, three waves, evidence base, synthesis, and sealing.
- [Stage operator](docs/assets/stage-operator.svg): R0 seeds, RCS / AUTH, SHA-256 snapshots, Q_GRD, and D1 evidence cards.

The full design, algorithm ledger, and interactive preview are on the [product page](https://w-jial03.github.io/zResearch/en/).

## Security and privacy

- M1 does not read local files from the workspace. M2 reads the local project to build its `D2` profile, but local sensitive identifiers matched by P0 checks are not sent to public networks.
- `zr_web_capture` and outbound queries pass a content-level P0 privacy check. This does not replace the host's own permissions, network, and approval controls.
- `.zresearch/` can contain local paths, project excerpts, and third-party full-text snapshots. **Do not commit it to Git**, and do not share it with untrusted parties.
- Demo media in the public repository must use an independent demo workspace or be fully redacted. Do not include screenshots or recordings with real names, employee IDs, internal paths, other workspaces, or internal project names.
- For vulnerabilities, follow [`SECURITY.md`](SECURITY.md) and use GitHub Security Advisories rather than a public issue.

## Repository layout

```text
zResearch/
├── packages/
│   └── zresearch/            # DSH plugin package
├── skills/
│   └── zresearch-workflow/   # Portable Agent Skill
├── docs/                     # Product page, design plates, release checklist
├── .github/workflows/        # CI
├── CHANGELOG.md
├── CONTRIBUTING.md
├── SECURITY.md
├── LICENSE
└── README.md
```

## Development and verification

```bash
# Plugin (from the repository root)
npm test
npm run build
npm run build:preview

# Skill
cd skills/zresearch-workflow
python3 - <<'PY'
from pathlib import Path
for path in Path("scripts").glob("*.py"):
    compile(path.read_text(encoding="utf-8"), str(path), "exec")
PY
tmp="$(mktemp -d)"
python3 scripts/zr_engine.py preflight --workspace "$tmp" --topic "evidence grounded research"
rm -rf "$tmp"
```

`lib/client.js` and `preview_ui.html` are generated files. After changing `src/client/`, rebuild and commit them.

The full CI also verifies generated-file synchronization, Skill init collision protection, and shared source-directory synchronization.

## Contributing

- Bugs and feature ideas: open a [GitHub Issue](https://github.com/w-jial03/zResearch/issues).
- Code contributions: fork the repository and open a Pull Request; read [CONTRIBUTING.md](CONTRIBUTING.md) first.
- Security reports: follow [SECURITY.md](SECURITY.md) and report privately through Security Advisories.
- No CLA is required; contributions are licensed under Apache-2.0.

## Maintenance and releases

Before a release, complete [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md), including naming consistency, privacy scanning, tests, release assets, and npm publication conditions.

## License

Apache License 2.0. See [`LICENSE`](LICENSE). Contributors should also read [`CONTRIBUTING.md`](CONTRIBUTING.md).
