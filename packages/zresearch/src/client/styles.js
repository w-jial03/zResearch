/**
 * 100% Native DeepSeek Harness (--dsw-*) Design Token Stylesheet for zresearch.
 * Adapts seamlessly to DSH Light Mode, Dark Mode, custom fonts, and system scale.
 */

export const WORKBENCH_CSS = `
.zr-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 3px 9px;
  border-radius: var(--dsw-radius-sm, 8px);
  border: 1px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #475569);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", sans-serif);
  font-size: 12px;
  font-weight: 500;
  line-height: 18px;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
  white-space: nowrap;
}
.zr-trigger:hover, .zr-trigger:focus-visible {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
  color: var(--dsw-alias-label-primary, #0f172a);
  outline: none;
}
.zr-trigger.zr-trigger-active {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.08));
  border-color: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.10));
  color: var(--dsw-alias-label-primary, #0f172a);
}
.zr-trigger-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--dsw-alias-state-success-primary, #22c55e);
  flex: none;
}
.zr-trigger-dot.is-running {
  background: var(--dsw-alias-state-warn-primary, #f59e0b);
  box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.18);
}
.zr-trigger-count {
  font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  padding: 0 5px;
  border-radius: var(--dsw-radius-xs, 4px);
  background: var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.04));
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  color: var(--dsw-alias-label-tertiary, #64748b);
}

/* Backdrop & Elevated Sheet Dialog */
.zr-backdrop {
  position: fixed;
  inset: 0;
  z-index: 160;
  background: var(--dsw-alias-bg-mask-1, rgba(15, 23, 42, 0.28));
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  animation: arFadeIn 0.14s ease-out;
}
@keyframes arFadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

.zr-shell {
  width: min(1120px, calc(100vw - 40px));
  height: min(780px, calc(100vh - 44px));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  color: var(--dsw-alias-label-primary, #0f172a);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.11));
  border-radius: var(--dsw-radius-xl, 20px);
  box-shadow: var(--dsw-elevation-prominent, 0 12px 40px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.06));
  display: flex;
  flex-direction: column;
  overflow: hidden;
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", sans-serif);
  font-size: 13px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
.zr-shell * { box-sizing: border-box; }

/* Header Chrome */
.zr-header {
  height: 54px;
  flex: none;
  padding: 0 18px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.07));
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 12px;
  background: var(--dsw-alias-bg-layer-1, #ffffff);
}
.zr-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.zr-brand-icon {
  width: 26px;
  height: 26px;
  border-radius: var(--dsw-radius-sm, 8px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.10));
  background: var(--dsw-alias-bg-layer-2, #f8fafc);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-primary, #0f172a);
  flex: none;
}
.zr-brand-title {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--dsw-alias-label-primary, #0f172a);
}
.zr-spec-tag {
  font-family: var(--dsw-font-mono, ui-monospace, Menlo, monospace);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.04em;
  padding: 2px 6px;
  border-radius: var(--dsw-radius-xs, 4px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.10));
  color: var(--dsw-alias-label-tertiary, #64748b);
  white-space: nowrap;
}

/* Segmented Tab Control */
.zr-tabs {
  display: inline-flex;
  padding: 3px;
  border-radius: var(--dsw-radius-md, 10px);
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.055));
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  gap: 2px;
}
.zr-tab {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #475569);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  padding: 5px 14px;
  border-radius: var(--dsw-radius-sm, 8px);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: background 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
  white-space: nowrap;
}
.zr-tab:hover { color: var(--dsw-alias-label-primary, #0f172a); }
.zr-tab.active {
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  color: var(--dsw-alias-label-primary, #0f172a);
  font-weight: 700;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.07), 0 0 0 1px var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
}
.zr-tab-badge {
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.08));
  color: var(--dsw-alias-label-secondary, #475569);
}

.zr-header-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}
.zr-icon-btn {
  appearance: none;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--dsw-radius-sm, 8px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.10));
  background: transparent;
  color: var(--dsw-alias-label-secondary, #475569);
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 11px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background 0.12s ease, color 0.12s ease;
}
.zr-icon-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
  color: var(--dsw-alias-label-primary, #0f172a);
}
.zr-icon-btn:disabled {
  background: var(--dsw-alias-bg-base, #f1f5f9);
  border-color: var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  color: var(--dsw-alias-label-tertiary, #94a3b8);
  cursor: not-allowed;
  opacity: 0.7;
}

/* Main Content Area */
.zr-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--dsw-alias-bg-base, #f8fafc);
}

/* Pre-Flight Two-Column Studio */
.zr-pf-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.42fr) minmax(300px, 0.92fr);
}
.zr-pf-left {
  padding: 18px 20px 20px;
  overflow-y: auto;
  border-right: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.07));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.zr-pf-right {
  padding: 18px 18px 16px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: var(--dsw-alias-bg-base, #f8fafc);
}

.zr-field { display: flex; flex-direction: column; gap: 5px; }
.zr-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.zr-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--dsw-alias-label-primary, #0f172a);
}
.zr-hint {
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #64748b);
}
.zr-input, .zr-textarea, .zr-select {
  width: 100%;
  box-sizing: border-box;
  border-radius: var(--dsw-radius-sm, 8px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  background: var(--dsw-alias-bg-layer-2, #ffffff);
  color: var(--dsw-alias-label-primary, #0f172a);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", sans-serif);
  font-size: 12.8px;
  line-height: 1.5;
  padding: 7px 10px;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.zr-input, .zr-select {
  height: 34px;
  padding: 0 10px;
}
.zr-input::placeholder, .zr-textarea::placeholder {
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", sans-serif);
  font-size: 12.8px;
  font-weight: 400;
  color: var(--dsw-alias-label-tertiary, #94a3b8);
  opacity: 1;
}
.zr-input:focus, .zr-textarea:focus, .zr-select:focus {
  outline: none;
  border-color: var(--dsw-alias-brand-primary, #0f172a);
  box-shadow: 0 0 0 2px var(--dsw-alias-interactive-bg-hover, rgba(15, 23, 42, 0.08));
}
.zr-textarea { resize: vertical; min-height: 56px; }
.zr-input-mono { font-family: var(--dsw-font-mono, ui-monospace, Menlo, monospace); font-size: 12.5px; }

.zr-ws-row { display: flex; gap: 6px; align-items: center; }
.zr-ws-row .zr-input { flex: 1; min-width: 0; width: auto; }
.zr-ws-row .zr-btn-secondary { height: 34px; }
.zr-row-3 {
  display: grid;
  grid-template-columns: minmax(0, 1.65fr) minmax(0, 0.6fr) minmax(0, 0.75fr);
  gap: 10px;
  align-items: end;
}
.zr-row-3 > .zr-field { min-width: 0; }
.zr-row-3 > .zr-field > .zr-label { line-height: 20px; height: 20px; white-space: nowrap; }
.zr-depth-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  height: 20px;
  flex-wrap: nowrap;
}
.zr-depth-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  height: 20px;
  white-space: nowrap;
  overflow: hidden;
}
.zr-depth-title .zr-label {
  line-height: 20px;
  white-space: nowrap;
  flex-shrink: 0;
}
.zr-depth-title .zr-hint {
  line-height: 20px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.zr-xdom-pill {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 20px;
  min-width: 56px;
  padding: 0 7px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14));
  background: var(--dsw-alias-bg-layer-2, #ffffff);
  color: var(--dsw-alias-label-secondary, #475569);
  font-family: inherit;
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.zr-xdom-pill:hover {
  border-color: var(--dsw-alias-label-primary, #0f172a);
  color: var(--dsw-alias-label-primary, #0f172a);
}
.zr-xdom-pill.active {
  background: var(--dsw-alias-button-contrast-fill, #0f172a);
  border-color: var(--dsw-alias-button-contrast-fill, #0f172a);
  color: var(--dsw-alias-label-primary-inverted, #ffffff);
}

/* Inline Segmented Control (Depth: QUICK / STANDARD / DEEP) */
.zr-seg {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  height: 34px;
  box-sizing: border-box;
  padding: 2px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.055));
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  gap: 2px;
}
.zr-seg-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #475569);
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-weight: 500;
  height: 100%;
  padding: 0 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.12s ease;
}
.zr-seg-btn.active {
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  color: var(--dsw-alias-label-primary, #0f172a);
  font-weight: 700;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

/* 3x3 Stage Track Grid */
.zr-stage-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
}
.zr-stage-card {
  border-radius: var(--dsw-radius-sm, 8px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.10));
  background: var(--dsw-alias-bg-layer-2, #ffffff);
  padding: 8px 9px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  cursor: pointer;
  transition: border-color 0.12s ease, background 0.12s ease, opacity 0.12s ease;
  user-select: none;
}
.zr-stage-card:hover {
  border-color: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.22));
}
.zr-stage-card.is-off {
  opacity: 0.48;
  border-style: dashed;
  background: transparent;
}
.zr-stage-card.is-on {
  border-color: var(--dsw-alias-label-primary, #0f172a);
}
.zr-stage-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.zr-stage-code {
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-weight: 700;
  color: var(--dsw-alias-label-primary, #0f172a);
}
.zr-stage-name {
  font-size: 11.8px;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary, #334155);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.zr-stage-quota {
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary, #64748b);
}

/* Tier Pills (Monochrome Architectural Grammar) */
.zr-tier {
  appearance: none;
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  padding: 1px 6px;
  border-radius: var(--dsw-radius-xs, 4px);
  cursor: pointer;
  line-height: 1.5;
  white-space: nowrap;
}
.zr-tier-core {
  background: var(--dsw-alias-button-contrast-fill, #0f172a);
  color: var(--dsw-alias-label-primary-inverted, #ffffff);
  border: 1px solid var(--dsw-alias-button-contrast-fill, #0f172a);
}
.zr-tier-support {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.08));
  color: var(--dsw-alias-label-primary, #0f172a);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14));
}
.zr-tier-scan {
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #64748b);
  border: 1px dashed var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.24));
}

/* Blueprint Preview Cards (Right Pane) */
.zr-card {
  border-radius: var(--dsw-radius-md, 12px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.09));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.zr-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.zr-card-title {
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--dsw-alias-label-tertiary, #64748b);
}

.zr-mode-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  background: var(--dsw-alias-bg-layer-2, #f8fafc);
  color: var(--dsw-alias-label-primary, #0f172a);
  white-space: nowrap;
}
.zr-mode-pill.is-m2 {
  background: var(--dsw-alias-button-contrast-fill, #0f172a);
  color: var(--dsw-alias-label-primary-inverted, #ffffff);
  border-color: transparent;
}
.zr-warn-box {
  font-size: 11.5px;
  padding: 7px 10px;
  border-radius: var(--dsw-radius-sm, 8px);
  border: 1px solid var(--dsw-alias-state-warn-primary, #f59e0b);
  color: var(--dsw-alias-label-primary, #0f172a);
  background: rgba(245, 158, 11, 0.08);
}

/* Live Attention Weight Bar */
.zr-wbar {
  display: flex;
  height: 22px;
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.18));
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.zr-wseg {
  display: flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  overflow: hidden;
  padding: 0 4px;
  border-right: 1px solid var(--dsw-alias-bg-layer-1, #ffffff);
}
.zr-wseg:last-child { border-right: none; }
.zr-wseg-core {
  background: var(--dsw-alias-button-contrast-fill, #0f172a);
  color: var(--dsw-alias-label-primary-inverted, #ffffff);
}
.zr-wseg-support {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.14));
  color: var(--dsw-alias-label-primary, #0f172a);
}
.zr-wseg-scan {
  background: repeating-linear-gradient(-45deg, transparent, transparent 3px, var(--dsw-alias-border-l2, rgba(0,0,0,0.12)) 3px, var(--dsw-alias-border-l2, rgba(0,0,0,0.12)) 4.5px);
  color: var(--dsw-alias-label-secondary, #475569);
}

/* Wave Rail */
.zr-waves { display: flex; flex-direction: column; gap: 6px; }
.zr-wave-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-base, #f8fafc);
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  font-size: 11.5px;
}
.zr-wave-idx {
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  color: var(--dsw-alias-label-tertiary, #64748b);
  min-width: 56px;
}
.zr-wave-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.zr-chip {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 7px;
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  border-radius: 4px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  color: var(--dsw-alias-label-primary, #0f172a);
}

/* Action Buttons */
.zr-actions {
  margin-top: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 6px;
}
.zr-btn-primary {
  appearance: none;
  width: 100%;
  height: 36px;
  border: none;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-button-contrast-fill, #0f172a);
  color: var(--dsw-alias-label-primary-inverted, #ffffff);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  white-space: nowrap;
  flex-shrink: 0;
  transition: opacity 0.14s ease, transform 0.08s ease;
}
.zr-btn-primary:hover { opacity: 0.9; }
.zr-btn-primary:active { transform: translateY(0.5px); }
.zr-btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }

.zr-btn-secondary {
  appearance: none;
  height: 32px;
  padding: 0 12px;
  border-radius: var(--dsw-radius-sm, 8px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.13));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  color: var(--dsw-alias-label-primary, #0f172a);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background 0.12s ease;
}
.zr-btn-secondary:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
}
.zr-btn-secondary:disabled {
  background: var(--dsw-alias-bg-base, #f1f5f9);
  border-color: var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  color: var(--dsw-alias-label-tertiary, #94a3b8);
  cursor: not-allowed;
  opacity: 0.85;
}
.zr-btn-secondary:disabled:hover {
  background: var(--dsw-alias-bg-base, #f1f5f9);
}

/* Progress Tab Layout */
.zr-prog-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 264px minmax(0, 1fr);
}
.zr-run-list {
  border-right: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.07));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  padding: 12px 10px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.zr-run-item {
  width: 100%;
  text-align: left;
  appearance: none;
  font-family: inherit;
  border: 1px solid transparent;
  background: transparent;
  border-radius: var(--dsw-radius-sm, 8px);
  padding: 9px 10px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.zr-run-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.05)); }
.zr-run-item.active {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.08));
  border-color: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
}
.zr-run-title {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--dsw-alias-label-primary, #0f172a);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.zr-run-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 10px;
  color: var(--dsw-alias-label-tertiary, #64748b);
  font-variant-numeric: tabular-nums;
}

.zr-prog-main {
  padding: 18px 20px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.zr-kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}
.zr-kpi {
  border-radius: var(--dsw-radius-md, 10px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.09));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  padding: 10px 12px;
}
.zr-kpi-k {
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--dsw-alias-label-tertiary, #64748b);
  text-transform: uppercase;
}
.zr-kpi-v {
  margin-top: 3px;
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 15px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-primary, #0f172a);
}
.zr-kpi-sub {
  margin-top: 2px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #64748b);
}

.zr-prog-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.zr-prog-table th {
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--dsw-alias-label-tertiary, #64748b);
  text-align: left;
  padding: 7px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.10));
}
.zr-prog-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.06));
  vertical-align: middle;
}
.zr-prog-table tr:last-child td { border-bottom: none; }
.zr-bar-track {
  width: 84px;
  height: 5px;
  border-radius: 999px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.10));
  overflow: hidden;
  display: inline-block;
  vertical-align: middle;
  margin-right: 7px;
}
.zr-bar-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--dsw-alias-button-contrast-fill, #0f172a);
  transition: width 0.25s ease;
}
.zr-bar-fill.is-done { background: var(--dsw-alias-state-success-primary, #22c55e); }

/* Status Pills */
.zr-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
}
.zr-status.is-pass { color: var(--dsw-alias-state-success-primary, #16a34a); border-color: rgba(34, 197, 94, 0.35); background: rgba(34, 197, 94, 0.08); }
.zr-status.is-warn { color: var(--dsw-alias-state-warn-primary, #d97706); border-color: rgba(245, 158, 11, 0.35); background: rgba(245, 158, 11, 0.08); }
.zr-status.is-fail { color: var(--dsw-alias-state-error-primary, #dc2626); border-color: rgba(220, 38, 38, 0.35); background: rgba(220, 38, 38, 0.08); }
.zr-status.is-idle { color: var(--dsw-alias-label-tertiary, #64748b); border-color: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14)); background: var(--dsw-alias-bg-base, rgba(15, 23, 42, 0.03)); }

/* Error / Notice Banners */
.zr-err-box {
  font-size: 12px;
  padding: 9px 12px;
  border-radius: var(--dsw-radius-sm, 8px);
  border: 1px solid rgba(220, 38, 38, 0.35);
  background: rgba(220, 38, 38, 0.06);
  color: var(--dsw-alias-label-primary, #0f172a);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.zr-idle-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-radius: var(--dsw-radius-md, 10px);
  border: 1px dashed var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.22));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  flex-wrap: wrap;
}

/* Session Mode Toggle Row */
.zr-launch-mode {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary, #475569);
  padding: 6px 8px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
}
.zr-launch-mode label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}

/* Live Trace Timeline */
.zr-trace-list {
  display: flex;
  flex-direction: column;
  max-height: 200px;
  overflow-y: auto;
  font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  line-height: 1.5;
}
.zr-trace-row {
  display: grid;
  grid-template-columns: 62px 104px minmax(0, 1fr);
  gap: 8px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.05));
  align-items: baseline;
}
.zr-trace-row:last-child { border-bottom: none; }
.zr-trace-ts {
  color: var(--dsw-alias-label-tertiary, #64748b);
  font-variant-numeric: tabular-nums;
}
.zr-trace-ev {
  font-weight: 700;
  color: var(--dsw-alias-label-primary, #0f172a);
  white-space: nowrap;
}
.zr-trace-ev.is-ev-ok { color: var(--dsw-alias-state-success-primary, #16a34a); }
.zr-trace-ev.is-ev-warn { color: var(--dsw-alias-state-warn-primary, #d97706); }
.zr-trace-ev.is-ev-fail { color: var(--dsw-alias-state-error-primary, #dc2626); }
.zr-trace-msg {
  color: var(--dsw-alias-label-secondary, #334155);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* In-Session Progress Dock (conversation.input.dock) */
.zr-dock {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 12px;
  margin-bottom: 6px;
  border-radius: var(--dsw-radius-md, 10px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.10));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  color: var(--dsw-alias-label-primary, #0f172a);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", sans-serif);
  font-size: 11.5px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
  box-sizing: border-box;
}
.zr-dock-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
  overflow: hidden;
}
.zr-dock-topic {
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 180px;
}
.zr-dock-pills {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.zr-dock-pill {
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  background: var(--dsw-alias-bg-base, #f8fafc);
  color: var(--dsw-alias-label-secondary, #475569);
  white-space: nowrap;
}
.zr-dock-pill.is-done {
  color: var(--dsw-alias-state-success-primary, #16a34a);
  border-color: rgba(34, 197, 94, 0.35);
  background: rgba(34, 197, 94, 0.07);
}
.zr-dock-trace {
  font-family: var(--dsw-font-mono, ui-monospace, monospace);
  font-size: 10.5px;
  color: var(--dsw-alias-label-tertiary, #64748b);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex: 1;
}
.zr-dock-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}
.zr-dock-btn {
  appearance: none;
  height: 24px;
  padding: 0 8px;
  border-radius: var(--dsw-radius-xs, 6px);
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  background: transparent;
  color: var(--dsw-alias-label-primary, #0f172a);
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease;
}
.zr-dock-btn:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
}
.zr-dock-btn.is-primary {
  background: var(--dsw-alias-button-contrast-fill, #0f172a);
  color: var(--dsw-alias-label-primary-inverted, #ffffff);
  border-color: transparent;
}

/* Spec Viewer Tab */
.zr-viewer-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.zr-viewer-bar {
  flex: none;
  padding: 8px 16px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.08));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.zr-viewer-frame {
  flex: 1;
  width: 100%;
  border: none;
  background: #ebebeb;
}

.zr-toast {
  position: absolute;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  padding: 7px 14px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-button-contrast-fill, #0f172a);
  color: var(--dsw-alias-label-primary-inverted, #ffffff);
  font-size: 12px;
  font-weight: 500;
  box-shadow: var(--dsw-elevation-prominent, 0 8px 24px rgba(0, 0, 0, 0.2));
  z-index: 20;
  pointer-events: none;
}

.zr-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 40px 20px;
  color: var(--dsw-alias-label-tertiary, #64748b);
  text-align: center;
}

@media (max-width: 860px) {
  .zr-pf-grid, .zr-prog-grid { grid-template-columns: 1fr; }
  .zr-stage-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .zr-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .zr-header { grid-template-columns: auto 1fr auto; }
}
`;
