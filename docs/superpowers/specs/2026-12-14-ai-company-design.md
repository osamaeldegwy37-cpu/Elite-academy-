# AI Content Company — Design (short)

## Intent
Run a "company" of 10 AI "employees" (the free GitHub tools from the reference video) to produce
**social media content**, controllable from phone and laptop, at zero cost.

## Goals
- Installable app (PWA) for mobile + laptop: the "office". Arabic, RTL.
  - 10 employees grouped in 4 departments (الإبداع / العقل / الكفاءة / الريموت), each card: role, tool, what it does for content, link.
  - Ready-made Arabic prompts per employee for social-media work (post, carousel, reel edit, trend research…), one-tap copy.
  - Task board (مطلوب / شغال / خلص) assigning tasks to employees, stored in localStorage.
  - Works offline (service worker).
- Arabic setup guide + script for the laptop installing the free tools, defaulting to the free brain (Gemini CLI), with notes for switching to Claude Code later.

## Non-goals
- No backend, no accounts, no paid hosting. No real AI calls from the app itself.

## Constraints
- Free: static hosting on GitHub Pages. Tools free; AI brain free tier (Gemini CLI). Honest about limits (some skills are Claude-Code-specific; phone remote needs laptop on).

## Approaches
1. Static PWA + setup guide (picked) — free, simple, works everywhere.
2. Native mobile app — store fees, slower, no benefit.
3. Hosted web app with backend/AI API — costs money (API keys), against the free goal.

## Builder's calls
Plain HTML/CSS/JS, no build step; dark + neon-lime style echoing the video; repo URLs as best known, marked to verify.
