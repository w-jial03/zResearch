#!/usr/bin/env node
/**
 * Generates a self-contained interactive UI preview (`preview_ui.html`)
 * showcasing the exact `zresearch` Workbench CSS & layout inside
 * realistic DSH Light Mode & Dark Mode `--dsw-*` design tokens.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WORKBENCH_CSS } from "../src/client/styles.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

const html = `<!DOCTYPE html>
<html lang="zh-CN" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>zResearch · Native DSH UI Preview (Light &amp; Dark)</title>
  <style>
    /* Exact DeepSeek Harness --dsw-* Light & Dark Token Mirror */
    :root, html[data-theme="light"] {
      --dsw-alias-bg-base: #f7f8fa;
      --dsw-alias-bg-layer-1: #ffffff;
      --dsw-alias-bg-layer-2: #ffffff;
      --dsw-alias-bg-layer-3: #f1f3f6;
      --dsw-alias-bg-mask-1: rgba(15, 23, 42, 0.24);
      --dsw-alias-border-l1: rgba(0, 0, 0, 0.06);
      --dsw-alias-border-l2: rgba(0, 0, 0, 0.11);
      --dsw-alias-border-l3: rgba(0, 0, 0, 0.18);
      --dsw-alias-label-primary: #0f172a;
      --dsw-alias-label-secondary: #475569;
      --dsw-alias-label-tertiary: #64748b;
      --dsw-alias-label-primary-inverted: #ffffff;
      --dsw-alias-button-contrast-fill: #1e293b;
      --dsw-alias-brand-primary: #0f172a;
      --dsw-alias-interactive-bg-hover: rgba(38, 49, 72, 0.06);
      --dsw-alias-state-success-primary: #22c55e;
      --dsw-alias-state-warn-primary: #f59e0b;
      --dsw-alias-state-error-primary: #dc2626;
      --dsw-radius-xs: 4px;
      --dsw-radius-sm: 8px;
      --dsw-radius-md: 12px;
      --dsw-radius-lg: 16px;
      --dsw-radius-xl: 20px;
      --dsw-elevation-prominent: 0 0 0 1px rgba(0,0,0,0.06), 0 6px 24px rgba(15,23,42,0.10), 0 2px 6px rgba(15,23,42,0.05);
      --dsw-font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif;
      --dsw-font-mono: "SF Mono", "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace;
    }
    html[data-theme="dark"] {
      --dsw-alias-bg-base: #13161c;
      --dsw-alias-bg-layer-1: #1b1f27;
      --dsw-alias-bg-layer-2: #222731;
      --dsw-alias-bg-layer-3: #2a303c;
      --dsw-alias-bg-mask-1: rgba(0, 0, 0, 0.54);
      --dsw-alias-border-l1: rgba(255, 255, 255, 0.07);
      --dsw-alias-border-l2: rgba(255, 255, 255, 0.13);
      --dsw-alias-border-l3: rgba(255, 255, 255, 0.22);
      --dsw-alias-label-primary: #f1f5f9;
      --dsw-alias-label-secondary: #cbd5e1;
      --dsw-alias-label-tertiary: #94a3b8;
      --dsw-alias-label-primary-inverted: #111827;
      --dsw-alias-button-contrast-fill: #f1f5f9;
      --dsw-alias-brand-primary: #f1f5f9;
      --dsw-alias-interactive-bg-hover: rgba(255, 255, 255, 0.08);
      --dsw-alias-state-success-primary: #22c55e;
      --dsw-alias-state-warn-primary: #f59e0b;
      --dsw-alias-state-error-primary: #f87171;
      --dsw-elevation-prominent: 0 0 0 1px rgba(255,255,255,0.09), 0 16px 48px rgba(0,0,0,0.48);
    }

    html, body {
      margin: 0; height: 100%; background: var(--dsw-alias-bg-base);
      color: var(--dsw-alias-label-primary); font-family: var(--dsw-font-family);
    }
    /* Simulated DSH Chrome */
    .dsh-mock-bar {
      height: 46px; padding: 0 16px; display: flex; align-items: center; justify-content: space-between;
      border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1);
    }
    .dsh-mock-left { display: flex; align-items: center; gap: 10px; font-size: 13px; font-weight: 600; }
    .dsh-mock-right { display: flex; align-items: center; gap: 8px; }
    .dsh-mock-pill {
      height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2);
      background: transparent; color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer;
    }
    .dsh-mock-pill:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
    .dsh-mock-canvas {
      padding: 28px; display: flex; flex-direction: column; align-items: center; justify-content: center;
      min-height: calc(100vh - 46px); gap: 14px; color: var(--dsw-alias-label-tertiary); font-size: 13px;
    }
    ${WORKBENCH_CSS}
  </style>
</head>
<body>
  <header class="dsh-mock-bar">
    <div class="dsh-mock-left">
      <span>DeepSeek Harness · 会话标题栏模拟</span>
      <span class="zr-spec-tag">PREVIEW HARNESS</span>
    </div>
    <div class="dsh-mock-right">
      <button class="zr-trigger zr-trigger-active" id="mockTrigger">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6.2"/><polygon points="10.6,5.4 9.1,9.1 5.4,10.6 6.9,6.9" fill="currentColor" stroke="none"/></svg>
        <span>zResearch</span>
        <span class="zr-trigger-dot"></span>
        <span class="zr-trigger-count">2</span>
      </button>
      <button class="dsh-mock-pill" id="themeBtn">切换暗色 / 亮色主题</button>
    </div>
  </header>

  <main class="dsh-mock-canvas">
    <div>点击右上角 <strong>zResearch</strong> 按钮打开/关闭工作台，或点击「切换暗色 / 亮色主题」检验 <code>--dsw-*</code> 原生融合效果。</div>
  </main>

  <div class="zr-backdrop" id="workbenchBackdrop">
    <section class="zr-shell">
      <header class="zr-header">
        <div class="zr-brand">
          <span class="zr-brand-icon">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6.2"/><polygon points="10.6,5.4 9.1,9.1 5.4,10.6 6.9,6.9" fill="currentColor" stroke="none"/></svg>
          </span>
          <span class="zr-brand-title">zResearch</span>
          <span class="zr-spec-tag">ZR-WF-001 · v${pkg.version}</span>
        </div>
        <nav class="zr-tabs" id="tabNav">
          <button class="zr-tab active" data-tab="preflight">配置与启动</button>
          <button class="zr-tab" data-tab="progress">波次进度 <span class="zr-tab-badge">2</span></button>
          <button class="zr-tab" data-tab="report">规格书与审计</button>
        </nav>
        <div class="zr-header-right">
          <button class="zr-icon-btn" id="themeBtnInner">◐ 主题</button>
          <button class="zr-icon-btn" id="closeBtn">ESC 关闭</button>
        </div>
      </header>
      <div class="zr-body" id="tabBody"></div>
    </section>
  </div>

  <script>
    (function () {
      const STAGES = [
        ["S1", "新闻与产业动态"], ["S2", "学术论文与综述"], ["S3", "开源与工程项目"],
        ["S4", "技术标准与白皮书"], ["S5", "专利与知识产权"], ["S6", "基准评测与数据集"],
        ["S7", "产品竞品与规格书"], ["S8", "政策法规与安全合规"], ["S9", "专家社区与踩坑实录"]
      ];
      const QUOTA = { quick: { CORE: 4, SUPPORT: 2, SCAN: 1 }, standard: { CORE: 8, SUPPORT: 3, SCAN: 1 }, deep: { CORE: 12, SUPPORT: 5, SCAN: 2 } };
      const DEEP = { quick: { CORE: 1, SUPPORT: 0, SCAN: 0 }, standard: { CORE: 4, SUPPORT: 1, SCAN: 0 }, deep: { CORE: 6, SUPPORT: 2, SCAN: 0 } };
      const CYCLE = { CORE: "SUPPORT", SUPPORT: "SCAN", SCAN: "CORE" };
      const W = { CORE: 3, SUPPORT: 2, SCAN: 1 };

      let tab = "preflight";
      let depth = "standard";
      let mode = "M2";
      let selected = ["S1", "S2", "S3", "S4", "S5"];
      let tiers = { S1: "SUPPORT", S2: "CORE", S3: "CORE", S4: "SUPPORT", S5: "SCAN", S6: "SUPPORT", S7: "SCAN", S8: "SCAN", S9: "SUPPORT" };

      const body = document.getElementById("tabBody");
      const backdrop = document.getElementById("workbenchBackdrop");

      function toggleTheme() {
        const cur = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", cur);
      }
      document.getElementById("themeBtn").onclick = toggleTheme;
      document.getElementById("themeBtnInner").onclick = toggleTheme;
      document.getElementById("mockTrigger").onclick = () => { backdrop.style.display = backdrop.style.display === "none" ? "flex" : "none"; };
      document.getElementById("closeBtn").onclick = () => { backdrop.style.display = "none"; };
      backdrop.onclick = (e) => { if (e.target === backdrop) backdrop.style.display = "none"; };

      document.querySelectorAll("#tabNav .zr-tab").forEach((b) => {
        b.onclick = () => {
          tab = b.dataset.tab;
          document.querySelectorAll("#tabNav .zr-tab").forEach((x) => x.classList.toggle("active", x === b));
          render();
        };
      });

      function render() {
        if (tab === "preflight") {
          const totalW = selected.reduce((a, s) => a + W[tiers[s]], 0) || 1;
          const w1 = selected.filter((s) => tiers[s] === "CORE");
          const w2 = selected.filter((s) => tiers[s] === "SUPPORT");
          const w3 = selected.filter((s) => tiers[s] === "SCAN");
          body.innerHTML = \`
            <div class="zr-pf-grid">
              <div class="zr-pf-left">
                <div class="zr-field">
                  <div class="zr-label-row"><label class="zr-label">1. 研究主题</label><span class="zr-hint">必填 · 自动匹配 466 跨领域权威种子</span></div>
                  <input class="zr-input" value="机器人仿真三维资产与物理属性生成技术" />
                </div>
                <div class="zr-field">
                  <div class="zr-label-row">
                    <label class="zr-label">2. 工作目录（自动路由 M1 / M2）</label>
                    <button type="button" class="zr-mode-pill \${mode === 'M2' ? 'is-m2' : ''}" id="modeToggleBtn" style="cursor:pointer">\${mode === 'M2' ? 'M2 项目对标 · 14 文件' : 'M1 空目录探索'}</button>
                  </div>
                  <div class="zr-ws-row">
                    <input class="zr-input zr-input-mono" value="/workspace/project-nebula-rig" />
                    <button class="zr-btn-secondary">扫描</button>
                  </div>
                </div>
                <div class="zr-field">
                  <div class="zr-label-row"><label class="zr-label">3. 核心目标与重点问题</label><span class="zr-hint">选填 · 留空自动拆解且不干扰权重模板</span></div>
                  <textarea class="zr-textarea" rows="2">对比主流铰接物体生成与仿真在环物理精修路线，并诊断本地 URDF 管线的物理稳定性与依赖冲突。</textarea>
                </div>
                <div class="zr-row-3">
                  <div class="zr-field">
                    <label class="zr-label">4. 研究深度</label>
                    <div class="zr-seg">
                      \${["quick","standard","deep"].map((d) => \`<button class="zr-seg-btn \${depth===d?'active':''}" data-depth="\${d}">\${d.toUpperCase()}</button>\`).join("")}
                    </div>
                  </div>
                  <div class="zr-field"><label class="zr-label">5. 最大并发</label><input class="zr-input zr-input-mono" type="number" value="4" /></div>
                  <div class="zr-field"><label class="zr-label">时间窗</label><input class="zr-input zr-input-mono" value="2024-2026" /></div>
                </div>
                <div class="zr-field">
                  <div class="zr-label-row"><label class="zr-label">6. 检索源与 3 档注意力（点卡片开关，点右侧徽章切 CORE/SUPPORT/SCAN）</label></div>
                  <div class="zr-stage-grid">
                    \${STAGES.map(([code, nm]) => {
                      const on = selected.includes(code);
                      const t = tiers[code];
                      return \`<div class="zr-stage-card \${!on?'is-off':(t==='CORE'?'is-core':'')}" data-st="\${code}">
                        <div class="zr-stage-top">
                          <span class="zr-stage-code">\${on?'✓ ':'○ '}\${code}</span>
                          <button class="zr-tier zr-tier-\${t.toLowerCase()}" data-tier="\${code}">\${t}</button>
                        </div>
                        <div class="zr-stage-name">\${nm}</div>
                        <div class="zr-stage-quota">\${on ? \`配额 \${QUOTA[depth][t]} · 深读 ≥\${DEEP[depth][t]}\` : '未启用'}</div>
                      </div>\`;
                    }).join("")}
                  </div>
                </div>
              </div>
              <div class="zr-pf-right">
                <div class="zr-card">
                  <div class="zr-card-head"><span class="zr-card-title">注意力权重分布</span><span class="zr-hint">\${selected.length} 轨道</span></div>
                  <div class="zr-wbar">
                    \${selected.map((s) => \`<div class="zr-wseg zr-wseg-\${tiers[s].toLowerCase()}" style="flex:\${W[tiers[s]]}">\${s} \${Math.round(W[tiers[s]]/totalW*100)}%</div>\`).join("")}
                  </div>
                  <div class="zr-hint">\${mode==='M2' ? '模式：M2 双模对标（输出 Part I + Part II + Part III，启用 P0 隐私墙）' : '模式：M1 纯领域探索（仅输出 Part I + Part III）'}</div>
                </div>
                <div class="zr-card">
                  <div class="zr-card-head"><span class="zr-card-title">3 波次调度预览</span><span class="zr-hint">并行 ≤4</span></div>
                  <div class="zr-waves">
                    <div class="zr-wave-row"><span class="zr-wave-idx">WAVE 1</span><div class="zr-wave-chips">\${w1.map(s=>\`<span class="zr-chip">\${s} CORE</span>\`).join("")}\${mode==='M2'?'<span class="zr-chip">∥ D2 本地画像</span>':''}</div></div>
                    <div class="zr-wave-row"><span class="zr-wave-idx">WAVE 2</span><div class="zr-wave-chips">\${w2.map(s=>\`<span class="zr-chip">\${s} SUPP</span>\`).join("") || '<span class="zr-hint">-</span>'}</div></div>
                    <div class="zr-wave-row"><span class="zr-wave-idx">WAVE 3</span><div class="zr-wave-chips">\${w3.map(s=>\`<span class="zr-chip">\${s} SCAN</span>\`).join("") || '<span class="zr-hint">-</span>'}</div></div>
                    \${depth === "deep" ? '<div class="zr-wave-row"><span class="zr-wave-idx">WAVE 4</span><div class="zr-wave-chips"><span class="zr-chip">R1 批判追查</span></div></div>' : ''}
                  </div>
                </div>
                <div class="zr-card">
                  <div class="zr-card-head"><span class="zr-card-title">V1 校验与封存契约</span><span class="zr-hint">SHA-256</span></div>
                  <div style="font-size:11.5px;color:var(--dsw-alias-label-secondary);line-height:1.65">
                    • 抓取原文自动落盘内容寻址快照（snapshots/&lt;sha256&gt;.txt）<br/>
                    • 强制深读利用率 D_UTIL ≥ 80%、引用覆盖 C_COV ≥ 65%<br/>
                    • 交付固定 3 件套（report.html / report.md / README.md）+ manifest.json 哈希封存
                  </div>
                </div>
                <div class="zr-actions">
                  <button class="zr-btn-primary">确认并在当前会话启动研究</button>
                  <button class="zr-btn-secondary">仅创建运行目录与 Brief（不发消息）</button>
                </div>
              </div>
            </div>\`;
          body.querySelector("#modeToggleBtn").onclick = () => { mode = mode === "M2" ? "M1" : "M2"; render(); };
          body.querySelectorAll("[data-depth]").forEach((b) => { b.onclick = () => { depth = b.dataset.depth; render(); }; });
          body.querySelectorAll("[data-st]").forEach((c) => {
            c.onclick = () => {
              const s = c.dataset.st;
              if (selected.includes(s)) { if (selected.length > 1) selected = selected.filter(x => x !== s); }
              else { selected = [...selected, s].sort(); }
              render();
            };
          });
          body.querySelectorAll("[data-tier]").forEach((b) => {
            b.onclick = (e) => {
              e.stopPropagation();
              const s = b.dataset.tier;
              if (!selected.includes(s)) selected = [...selected, s].sort();
              tiers[s] = CYCLE[tiers[s]];
              render();
            };
          });
        } else if (tab === "progress") {
          body.innerHTML = \`
            <div class="zr-prog-grid">
              <div class="zr-run-list">
                <div style="padding:2px 6px 6px"><span class="zr-card-title">运行历史 (2)</span></div>
                <button class="zr-run-item active">
                  <div class="zr-run-title">机器人仿真三维资产与物理属性生成技术</div>
                  <div class="zr-run-meta"><span class="zr-status is-pass">PASS</span><span>M2</span><span>29 卡</span></div>
                  <div class="zr-run-meta">ZR-20261214-085210</div>
                </button>
                <button class="zr-run-item">
                  <div class="zr-run-title">开源向量数据库索引结构与混合检索演进</div>
                  <div class="zr-run-meta"><span class="zr-status is-warn">RUNNING</span><span>M1</span><span>14 卡</span></div>
                  <div class="zr-run-meta">ZR-20261215-102400</div>
                </button>
              </div>
              <div class="zr-prog-main">
                <div class="zr-card">
                  <div class="zr-card-head">
                    <div>
                      <div style="font-size:15px;font-weight:700">机器人仿真三维资产与物理属性生成技术</div>
                      <div class="zr-hint" style="font-family:var(--dsw-font-mono);margin-top:2px">ZR-20261214-085210 · M2 · STANDARD · algorithm_model · 34 锚点</div>
                    </div>
                    <div style="display:flex;gap:6px">
                      <button class="zr-btn-secondary">执行 V1 校验与封存</button>
                      <button class="zr-btn-primary" style="width:auto;height:32px;padding:0 14px;font-size:12px" id="jumpReportBtn">查看规格书 HTML</button>
                    </div>
                  </div>
                </div>
                <div class="zr-kpi-grid">
                  <div class="zr-kpi"><div class="zr-kpi-k">C_COV 引用覆盖</div><div class="zr-kpi-v">92.3%</div><div class="zr-kpi-sub">目标 ≥ 65%</div></div>
                  <div class="zr-kpi"><div class="zr-kpi-k">D_UTIL 深读利用</div><div class="zr-kpi-v">100%</div><div class="zr-kpi-sub">目标 ≥ 80%</div></div>
                  <div class="zr-kpi"><div class="zr-kpi-k">证据 / 深读 / 快照</div><div class="zr-kpi-v">29 / 21 / 19</div><div class="zr-kpi-sub">含 2 降级</div></div>
                  <div class="zr-kpi"><div class="zr-kpi-k">P_VAL / 哈希封存</div><div class="zr-kpi-v">SEALED</div><div class="zr-kpi-sub">P_VAL 1.00 (62/62)</div></div>
                </div>
                <div class="zr-card" style="padding:0;overflow:hidden">
                  <table class="zr-prog-table">
                    <thead><tr><th>阶段</th><th>优先级</th><th>总实采 / Q_k</th><th>深读 / D_k</th><th>状态</th></tr></thead>
                    <tbody>
                      <tr><td><strong style="font-family:var(--dsw-font-mono)">S2</strong> 学术论文与综述</td><td><span class="zr-tier zr-tier-core">CORE · 27%</span></td><td style="font-family:var(--dsw-font-mono)"><span class="zr-bar-track"><span class="zr-bar-fill is-done" style="width:100%"></span></span>8/8</td><td style="font-family:var(--dsw-font-mono)"><span class="zr-bar-track"><span class="zr-bar-fill is-done" style="width:100%"></span></span>6/4</td><td><span class="zr-status is-pass">达标</span></td></tr>
                      <tr><td><strong style="font-family:var(--dsw-font-mono)">S3</strong> 开源与工程项目</td><td><span class="zr-tier zr-tier-core">CORE · 27%</span></td><td style="font-family:var(--dsw-font-mono)"><span class="zr-bar-track"><span class="zr-bar-fill is-done" style="width:100%"></span></span>8/8</td><td style="font-family:var(--dsw-font-mono)"><span class="zr-bar-track"><span class="zr-bar-fill is-done" style="width:100%"></span></span>5/4</td><td><span class="zr-status is-pass">达标</span></td></tr>
                      <tr><td><strong style="font-family:var(--dsw-font-mono)">S1</strong> 新闻与产业动态</td><td><span class="zr-tier zr-tier-support">SUPPORT · 18%</span></td><td style="font-family:var(--dsw-font-mono)"><span class="zr-bar-track"><span class="zr-bar-fill is-done" style="width:100%"></span></span>4/3</td><td style="font-family:var(--dsw-font-mono)"><span class="zr-bar-track"><span class="zr-bar-fill is-done" style="width:100%"></span></span>4/1</td><td><span class="zr-status is-pass">达标</span></td></tr>
                      <tr><td><strong style="font-family:var(--dsw-font-mono)">S4</strong> 技术标准与白皮书</td><td><span class="zr-tier zr-tier-support">SUPPORT · 18%</span></td><td style="font-family:var(--dsw-font-mono)"><span class="zr-bar-track"><span class="zr-bar-fill is-done" style="width:100%"></span></span>4/3</td><td style="font-family:var(--dsw-font-mono)"><span class="zr-bar-track"><span class="zr-bar-fill is-done" style="width:100%"></span></span>4/1</td><td><span class="zr-status is-pass">达标</span></td></tr>
                      <tr><td><strong style="font-family:var(--dsw-font-mono)">S5</strong> 专利与知识产权</td><td><span class="zr-tier zr-tier-scan">SCAN · 9%</span></td><td style="font-family:var(--dsw-font-mono)"><span class="zr-bar-track"><span class="zr-bar-fill is-done" style="width:100%"></span></span>5/1</td><td style="font-family:var(--dsw-font-mono)"><span class="zr-bar-track"><span class="zr-bar-fill is-done" style="width:100%"></span></span>2/0</td><td><span class="zr-status is-pass">达标</span></td></tr>
                    </tbody>
                  </table>
                </div>
                <div class="zr-card">
                  <div class="zr-card-head"><span class="zr-card-title">离线防篡改清单审计（manifest.json）</span><span class="zr-status is-pass">VERIFIED · 28 文件</span></div>
                  <div style="font-family:var(--dsw-font-mono);font-size:11px;color:var(--dsw-alias-label-secondary)">SEAL SHA-256: 9f4e2b8c7d1a6e3f09b4a5d2e1c8f7b3a4d9e0c1f2b3a4d5e6f7a8b9c0d1e2f3 · SNAPSHOTS: 19</div>
                </div>
              </div>
            </div>\`;
          body.querySelector("#jumpReportBtn").onclick = () => {
            tab = "report";
            document.querySelectorAll("#tabNav .zr-tab").forEach((x) => x.classList.toggle("active", x.dataset.tab === "report"));
            render();
          };
        } else {
          body.innerHTML = \`
            <div class="zr-viewer-wrap">
              <div class="zr-viewer-bar">
                <div style="display:flex;align-items:center;gap:8px">
                  <select class="zr-select" style="width:auto;padding:4px 8px;font-size:12px">
                    <option>ZR-20261214-085210 · 机器人仿真三维资产与物理属性生成技术 (PASS)</option>
                  </select>
                  <span class="zr-status is-pass">SHA-256 SEALED · 9f4e2b8c7d</span>
                </div>
                <div style="display:flex;gap:6px">
                  <button class="zr-icon-btn">复制 MD</button>
                  <button class="zr-icon-btn">Manifest</button>
                  <button class="zr-icon-btn">打印 / PDF</button>
                  <button class="zr-icon-btn">新窗口 ↗</button>
                </div>
              </div>
              <div class="zr-empty">
                <div style="font-weight:600;color:var(--dsw-alias-label-primary)">DSH 运行时此处直接内嵌渲染单色工程规格书 report.html</div>
                <div>包含悬停阶段说明权重条、点击 [S*-###] 弹出原文与深读抽屉、Part III 按阶段/纵深筛选证据卡片与 SHA-256 封存标。</div>
              </div>
            </div>\`;
        }
      }
      render();
    })();
  </script>
</body>
</html>
`;

const outPath = path.join(root, "preview_ui.html");
fs.writeFileSync(outPath, html, "utf8");
console.log(`[OK] Generated interactive Light/Dark UI preview: ${outPath}`);
