# Changelog

All notable changes to this project are documented in this file.

## [1.4.3] - 2026-12-23

### Changed

- Redesign the plugin icon (`icon.svg`, `icon-180.png`, `favicon.svg`) and README banners with a precision obsidian metallic-blue architectural Z emblem.
- Replace the second preview demo topic and refresh all workbench screenshots for `v1.4.3`.

## [1.4.2] - 2026-12-23

### Changed

- Redesign the plugin icon (`icon.svg`, `icon-180.png`, `favicon.svg`) with a vibrant tech-blue geometric Z emblem.
- Redesign the GitHub Pages landing page, README banners, root bilingual READMEs, and the DSH in-app plugin detail page (`packages/zresearch/README.md` & locales).
- Add sanitized workbench and sealed-report screenshots with `packages/zresearch/screenshots.json` for `dsh-market` detail pages.
- Include `icon-180.png`, `screenshots.json`, `assets/`, and `author` metadata in `packages/zresearch/package.json`.
- Attach an unversioned `zresearch.tgz` alongside the versioned tarball in GitHub Releases so `releases/latest/download/zresearch.tgz` remains stable across upgrades.

## [1.4.1] - 2026-12-18

### Fixed

- Show Wave 4 in the pre-flight preview for every DEEP run, including R1 critic follow-up without cross-domain transfer.
- Prevent runs created in the same second from overwriting each other in both the plugin and the standalone Skill.
- Invalidate the run-detail manifest cache when snapshot contents change.
- Scope active progress polling to the current workspace and slow idle polling.
- Skip content-level privacy fingerprinting during read-only pre-flight scans.
- Parse trace files incrementally instead of re-parsing the entire history on every poll.
- Keep the global running indicator accurate while session progress polling stays workspace-scoped.
- Default the workbench directory field to empty on every open (M1); users enter a project path manually, with no automatic workspace detection.
- Only show "reuse current session" when the workbench was opened from a session; sidebar opens start with a new paired session.

### Added

- Add a `自定义` attention preset option so per-stage CORE/SUPPORT/SCAN selections can be used as a manual profile.
- Add an article-style GitHub Pages landing page with system-design plates and an algorithm ledger.
- Add a README banner, M1/M2 comparison, direct download link, design links, and contribution entry points.
- Add English README and English product page with Chinese/English language switching.

### Changed

- Stabilized the attention preset dropdown width and removed English suffixes from its labels.
- Add repository, homepage, and bug tracker metadata to both package manifests.
- Use SHA-256-compatible Actions checkout and add manual release dispatch support.

## [1.4.0] - 2026-12-18

### Added

- DSH native plugin with 15 `zr_*` tools, 4 Web UI slots, and a three-tab workbench.
- Portable Python 3.6+ Skill with strict Pre-Flight confirmation and 3-wave execution.
- Provenance-bound SHA-256 snapshots, strict quote and metric grounding, RCS/AUTH gates.
- DEEP R1 critic follow-up, optional XDOM cross-domain transfer, and hash-bound claim audit.
- M2 privacy firewall with filename, content, internal-domain, and secret blocking.
- Fixed three-file report package and SHA-256 sealed manifest.

### Changed

- Consolidated the plugin and Skill into a monorepo with shared documentation and CI.
- Renamed the project, plugin package, tool prefix, API prefix, run directory, and report branding to zResearch / ZR-WF-001.
- Added DSH compatibility metadata, display locale files, an original icon, and Apache-2.0 licensing.
