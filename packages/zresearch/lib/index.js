/**
 * DeepSeek Harness Host Entry for `zresearch` (ZR-WF-001 v1.4).
 *
 * Mounts cleanly in ALL DSH profiles (web, desktop, headless):
 * - Registers 15 native tools on `ctx.tools` (when mounted)
 * - Registers bundled `zresearch` skill on `ctx.skills` (when mounted)
 * - Registers HTTP REST & Spec Preview routes on `ctx.webServer` (when mounted)
 * - Gracefully reuses optional `ctx.web` for search/fetch capture
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { registerZResearchTools } from "./host/tools.js";
import { registerZResearchRoutes } from "./host/routes.js";

export const name = "zresearch";

const SKILL_BODY_URL = new URL("../skills/zresearch.md", import.meta.url);
const RESOURCE_BASE = {
  kind: "directory",
  path: fileURLToPath(new URL("../skills/", import.meta.url))
};

const SKILL_CANDIDATE = {
  name: "zresearch",
  description:
    "Foolproof dual-mode autonomous research & local-project cross-identification engine (ZR-WF-001 v1.4). Runs strict read-only 6-setting Pre-Flight confirmation, 3-wave weighted research (CORE/SUPPORT/SCAN) with 466 open-web starter seeds, engine-computed RCS + AUTH>=5.5 gate, provenance-verified Quote/Metric Grounding, CamelCase/frequency P0 privacy blocking, DEEP R1 critic + optional XDOM + hash-bound BM25 Claim Audit (zr_audit_claims), and delivers a SHA-256 sealed 3-file spec package.",
  whenToUse:
    "Use whenever the user asks for autonomous domain research, literature/OSS/standards/patent survey, technology scouting, or comparing external research findings against a local workspace/codebase.",
  invocation: {
    modelInvocable: true,
    userInvocable: true
  },
  provider: "zresearch",
  source: "bundled",
  resourceBase: RESOURCE_BASE,
  rank: 20,
  locator: SKILL_BODY_URL
};

const skillProvider = {
  name: "zresearch",
  list: () => Promise.resolve([SKILL_CANDIDATE]),
  async get() {
    return {
      name: SKILL_CANDIDATE.name,
      description: SKILL_CANDIDATE.description,
      whenToUse: SKILL_CANDIDATE.whenToUse,
      invocation: SKILL_CANDIDATE.invocation,
      provider: SKILL_CANDIDATE.provider,
      source: SKILL_CANDIDATE.source,
      resourceBase: RESOURCE_BASE,
      content: await readFile(SKILL_BODY_URL, "utf8")
    };
  }
};

export function apply(ctx) {
  // 1. Register native zr_* tools when tool runtime is present
  ctx.inject(["tools"], (toolCtx) => {
    const disposeTools = registerZResearchTools(toolCtx);
    toolCtx.effect(() => disposeTools, "zresearch: tools");
  });

  // 2. Register bundled `zresearch` skill when skill registry is present
  ctx.inject(["skills"], (skillCtx) => {
    if (typeof skillCtx.skills?.registerProvider === "function") {
      skillCtx.effect(
        () => skillCtx.skills.registerProvider(() => skillProvider),
        "zresearch: skill-provider"
      );
    }
  });

  // 3. Register HTTP REST & Spec Viewer routes when webServer is present (web / desktop profiles)
  ctx.inject(["webServer"], (webCtx) => {
    webCtx.effect(
      () => registerZResearchRoutes(webCtx),
      "zresearch: webserver-routes"
    );
  });
}
