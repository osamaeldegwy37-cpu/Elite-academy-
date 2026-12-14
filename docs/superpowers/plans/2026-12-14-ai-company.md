# AI Content Company Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Free installable Arabic PWA ("مكتب الشركة") + laptop setup kit for a 10-employee AI social-media company.
**Architecture:** Static site at repo root (no build), ES modules; pure logic in `js/board.js` + `js/prompts.js` tested with `node --test`; UI in `js/app.js`; offline via `sw.js`. Setup kit clones the free tools and writes a team brief (GEMINI.md / AGENTS.md / CLAUDE.md) any AI CLI reads.
**Tech Stack:** HTML/CSS/JS, node:test, Playwright (smoke check), bash + PowerShell.
**Spec:** docs/superpowers/specs/2026-12-14-ai-company-design.md

## Global Constraints
- Arabic UI, `dir="rtl"`; zero cost; no backend; data only in localStorage.
- Default brain: Gemini CLI (`npm install -g @google/gemini-cli`), Claude Code optional.

## Review Focus
- Corrupt/missing localStorage JSON → app starts with empty board, no crash (test in Task 1).
- Empty task title → not added (Task 1).
- Prompt with no brand profile filled → placeholders replaced with neutral text, not "undefined" (Task 1).
- Narrow phone screen (375px) → no horizontal scroll (Task 2 smoke).
- Re-running install script → skips already-cloned repos, no failure (Task 3).

### Task 1: Pure logic
**Files:** `js/board.js`, `js/prompts.js`, `tests/logic.test.mjs`
**Produces:** `STATUSES=['todo','doing','done']`; `createTask(title, employeeId, now=Date.now()) -> Task|null`; `moveTask(tasks,id,status)`; `deleteTask(tasks,id)`; `loadTasks(storage) -> Task[]`; `saveTasks(storage,tasks)`; `fillPrompt(template, profile) -> string` replacing `{brand}` `{niche}` `{audience}` `{platform}`.
- [ ] tests → fail → implement → pass → commit

### Task 2: App shell + data + PWA
**Files:** `index.html`, `css/style.css`, `js/data.js` (DEPARTMENTS, EMPLOYEES with id/name/role/tool/repo/dept/desc/prompts), `js/app.js`, `manifest.webmanifest`, `sw.js`, `icons/*`
- [ ] Tabs: الفريق / المهام / البراند / ابدأ; employee sheet with copy buttons + "أضف مهمة"
- [ ] Playwright smoke at 375px and 1280px: renders 10 employees, add/move task persists after reload, no console errors → commit

### Task 3: Setup kit + docs + hosting
**Files:** `setup/install.sh`, `setup/install.ps1`, `setup/team-brief.md`, `setup/GUIDE-AR.md`, `README.md`
- [ ] Run install.sh with temp HOME twice (idempotent) → commit, push, enable GitHub Pages from branch root
