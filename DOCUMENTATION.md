# AI-Powered Smart Recruitment Screener — Documentation

**Author:** Aashish Kumar Das  
**Date:** April 28, 2026  
**Live URL:** [https://script.google.com/macros/s/AKfycbxVrqu-wsoBy29Ea8qjIAquKkNiDBDwrR9_Svs0ctiDlTxue7A9LkmdWcokRH4ND1s9_Q/exec](https://script.google.com/macros/s/AKfycbxVrqu-wsoBy29Ea8qjIAquKkNiDBDwrR9_Svs0ctiDlTxue7A9LkmdWcokRH4ND1s9_Q/exec)  
**Google Sheet:** [https://docs.google.com/spreadsheets/d/1pRYpgvm17pM5Hx-mYVXXGTXXI1kGkq3jqgjm5e_xYwI/edit](https://docs.google.com/spreadsheets/d/1pRYpgvm17pM5Hx-mYVXXGTXXI1kGkq3jqgjm5e_xYwI/edit)  
**Apps Script Project:** [https://script.google.com/d/1L3jfY6dVzpuEsMQH5ezuygtFxiOiWuRAplxHAL_WMb51f-vAiwWFwXkI/edit](https://script.google.com/d/1L3jfY6dVzpuEsMQH5ezuygtFxiOiWuRAplxHAL_WMb51f-vAiwWFwXkI/edit)

---

## 1. Explanation (What We Used & Why)

### System Architecture

The entire application runs on **Google Apps Script** — a serverless, cloud-based JavaScript runtime embedded within Google Workspace. No external servers, databases, or frameworks are required.

```
User's Browser ──► Google Apps Script (Backend) ──► OpenRouter AI API
                         │
              ┌──────────┼──────────┐
              ▼          ▼          ▼
         Google Drive  Google    Gmail /
         (File OCR)    Sheets   Calendar
```

### Technology Decisions

| Technology | What It Does | Why We Chose It |
|---|---|---|
| **Google Apps Script** | Serverless backend (all business logic) | Free hosting, zero server management, native access to Drive/Sheets/Gmail/Calendar APIs. No deployment cost or infrastructure overhead. |
| **Google Drive REST API v3** | Converts uploaded PDFs/DOCs to plain text via OCR | More reliable than the "Advanced Service" approach — works out of the box without manual API enablement. Uses `UrlFetchApp` + `ScriptApp.getOAuthToken()` for auth. |
| **OpenRouter API** | Routes AI inference requests to free models | Provides access to multiple free LLMs (Gemma 4, Nemotron, etc.) through a single API key. No credit card required. OpenAI-compatible format. |
| **Google Gemma 4 31B** | Primary AI model for resume analysis | Google's latest free model — strong at instruction following and structured JSON output. Falls back to 3 other free models if rate limited. |
| **Google Sheets** | Persistent data storage for screening results | Free, familiar to non-technical recruiters, supports filtering/sorting/export. Acts as a lightweight database. |
| **GmailApp** | Sends recruiter notification emails | Zero-config email within Google Workspace. Triggered automatically when match score > 80%. |
| **CalendarApp** | Creates interview scheduling events | Automatic 30-minute interview slot creation, 3 days from screening date, directly on recruiter's calendar. |
| **Vanilla HTML/CSS/JS** | Frontend (no React/Vue/Angular) | No build step, no npm dependencies, instant loading. Apps Script's `HtmlService` serves it directly. Keeps the project self-contained. |
| **CSS Custom Properties** | Theming system | All 30+ color/spacing/typography tokens defined in `:root`. Enables full theme changes by editing one block. |
| **clasp CLI** | Local development & deployment | Allows coding in VS Code instead of the browser-based editor. Supports `push`, `pull`, `deploy` from terminal. |

### Processing Pipeline

When a recruiter clicks "Analyze with AI," these 6 steps execute:

1. **File Upload** — Resume is read as Base64 in the browser, sent to the backend via `google.script.run` (Google's async RPC mechanism).

2. **Text Extraction** — The file is uploaded to Google Drive, copied as a Google Doc (triggering OCR for PDFs), text is extracted via `DocumentApp.openById().getBody().getText()`, and temporary files are deleted.

3. **AI Analysis** — The resume text and job description are sent to OpenRouter. A strict prompt forces the AI to return JSON with: `candidate_name`, `match_score` (0–100), `missing_skills[]`, and `summary`. If JSON parsing fails, an automatic retry with a stricter prompt is triggered.

4. **Data Storage** — Results are appended to the "Candidates" tab in Google Sheets with a timestamp.

5. **Automation** — If `match_score ≥ 80`, GmailApp sends a formatted notification email and CalendarApp creates an interview event.

6. **UI Rendering** — The frontend renders an animated result card with color-coded score badge, skill gap chips, and AI summary.

### Key Design Decisions

- **Multi-model fallback over single model** — Instead of relying on one free AI model (which gets rate limited), the system cycles through 4 models automatically. If Gemma 4 returns HTTP 429, it tries NVIDIA Nemotron 12B within 2 seconds, then Gemma 3, then Nemotron 9B.

- **Drive REST API over Advanced Services** — The Advanced Service required manual enablement in the Apps Script console, creating deployment friction. The REST API approach works immediately with zero setup.

- **`openById()` over `getActiveSpreadsheet()`** — `getActiveSpreadsheet()` returns `null` in web app context. We hardcoded the Sheet ID to ensure reliable read/write access.

- **Three-layer prompt engineering** — System prompt + user prompt + retry prompt ensures the AI always returns parseable JSON, even from models that tend to add markdown formatting.

### Challenges Faced

| Challenge | Problem | Solution |
|---|---|---|
| **Drive Auth Errors** | Advanced Service required manual API enablement, causing 403 errors | Replaced with native REST API calls via `UrlFetchApp` |
| **AI Rate Limits** | Free models throttled after rapid testing (HTTP 429) | Multi-model fallback — 4 models with automatic switching |
| **Response Parsing** | Different models return content in different JSON paths | Universal parser that checks 5 different response structures |
| **Sheet Access in Web App** | `getActiveSpreadsheet()` returns null from web app context | Used `openById()` with hardcoded Sheet ID |
| **Silent Failures** | Sheet saves and history loads failed without any user-visible error | Added status badges ("✅ Saved" / "⚠️ Error") and debug logging |

---

## 2. Upgradation (Creative Features & Future Improvements)

### Features Beyond the Basics Already Implemented

| Feature | Description |
|---|---|
| **Multi-model AI fallback** | 4-model rotation prevents rate limit failures — goes beyond a basic single-API call |
| **Automated email alerts** | Not just screening — auto-notifies recruiter with formatted candidate report when score > 80% |
| **Calendar integration** | Auto-creates interview slots on Google Calendar — connects screening to scheduling |
| **Drag-and-drop upload** | Supports drag-drop, click-to-browse, and multi-file upload with file type/size validation |
| **Real-time progress tracking** | 4-step animated progress bar (Upload → Extract → AI → Save) with live status text |
| **Score visualization** | Animated score bars with color-coded badges and category labels (Excellent/Moderate/Low) |
| **Screening history** | Persistent history table loaded from Google Sheets with refresh capability |
| **Sheet status badges** | UI shows whether data was saved to Sheets successfully or failed, with error details |

### Planned Future Improvements

| Improvement | Impact | Difficulty |
|---|---|---|
| **Bulk CSV/Excel Export** | Recruiters can download all screening data for offline analysis | Low |
| **Candidate Comparison View** | Side-by-side comparison of 2+ candidates for the same role | Medium |
| **Custom Scoring Weights** | Let recruiters assign importance weights per skill category (e.g., "React: 3x") | Medium |
| **Multi-language Resume Support** | Set `ocrLanguage` parameter for non-English resumes (Hindi, Spanish, etc.) | Low |
| **AI Model Selector in UI** | Dropdown to choose between free models based on quality vs speed preference | Low |
| **Candidate Ranking Leaderboard** | Sort all screened candidates by score with filterable leaderboard view | Medium |
| **ATS Webhook Integration** | POST results to external Applicant Tracking Systems via `UrlFetchApp` | Medium |
| **Settings Panel** | UI-based configuration for recruiter email, score threshold, and model selection — no code editing | Medium |
| **Resume Batch Processing** | Upload 10+ resumes at once for bulk screening against the same JD | Low |
| **Interview Feedback Loop** | After the interview, recruiter rates accuracy — data used to improve prompts | High |

---

## 3. UI/UX (Clean Interface & Smooth Experience)

### Design Philosophy

The interface follows a **"premium dark mode"** aesthetic with bold orange accents — designed to feel modern, professional, and visually engaging rather than a basic form.

### Visual Design Choices

| Element | Implementation |
|---|---|
| **Color Palette** | Deep black background (`#0a0806`) with vibrant orange accents (`#ff4d00` → `#ff6a1a`). All defined as CSS custom properties for easy theming. |
| **Typography** | System font stack (`Inter, -apple-system, sans-serif`) for fast loading and native feel across platforms. |
| **Glassmorphism** | Cards use `backdrop-filter: blur()` with semi-transparent backgrounds and subtle borders. |
| **Background Animation** | Two CSS-animated gradient orbs (orange/red hues) slowly rotate behind the content, creating depth. |
| **Micro-animations** | Buttons shimmer on hover, score bars animate to their value, cards slide in on render. |

### UX Flow

1. **Intuitive Upload** — Large dashed drop zone with clear instructions. Supports both drag-and-drop and click-to-browse. Files show name, size, and status (Pending → Processing → Done/Error).

2. **Smart Validation** — File type and size validated on both frontend (instant feedback) and backend (security). Job description has live character counter with color-coded hints (red < 20, amber < 100, green ≥ 100).

3. **Progress Transparency** — 4-step visual pipeline (Upload → Extract Text → AI Analysis → Save Results) with animated progress bar and status label — users always know what's happening.

4. **Rich Result Cards** — Score badge with color coding (green ≥ 80, amber ≥ 50, red < 50), animated progress bar, missing skill chips, AI summary, and automation status badge.

5. **Non-blocking Errors** — If the AI fails, the user sees a clear error card with the specific message. If the sheet save fails, a red badge appears — but the AI result is still shown. No error blocks the entire flow.

6. **Smooth Navigation** — Single-page layout with anchor-based sections (Screener, History, About) and smooth scrolling between them.

7. **Responsive Design** — Two-column layout collapses to single column on smaller screens. All touch targets are adequately sized for mobile use.

### Accessibility

- All interactive elements have `aria-label` attributes
- Form inputs have associated `<label>` elements
- Focus management with visible focus rings on keyboard navigation
- Screen reader-friendly status updates via `aria-live` regions
- Color choices maintain WCAG contrast ratios against the dark background

---

## 4. Scalability (Code Structure & Multi-User Handling)

### Code Organization

The codebase is organized into 5 files with clear separation of concerns:

```
Code.gs        → Backend logic (500+ lines)
                 ├── CONFIG block (all settings in one place)
                 ├── processResume() — main orchestrator
                 ├── extractText() — Drive API integration
                 ├── callAI() / _sendAIRequest() — AI with multi-model fallback
                 ├── validateJSON() — response parsing & sanitization
                 ├── saveToSheet() — data persistence
                 ├── getHistory() — data retrieval
                 └── triggerAutomation() — email + calendar

index.html     → Page structure (semantic HTML5, no inline logic)
styles.html    → All CSS (30+ custom properties, component-based)
script.html    → All frontend JS (state management, event handling, rendering)
appsscript.json → Manifest (scopes, runtime config)
```

### Scalability Features

| Aspect | How It's Handled |
|---|---|
| **Multi-user access** | Web app deployed with "Anyone" access — multiple recruiters can use it simultaneously. Each user's request is processed independently by Apps Script's serverless runtime. |
| **Concurrent requests** | Google Apps Script handles concurrency automatically — each `google.script.run` call spawns an independent server-side execution. No shared state between requests. |
| **Data isolation** | All data flows through a single Google Sheet. Rows are appended atomically — no race conditions on writes. |
| **Rate limit resilience** | 4-model fallback ensures the AI layer doesn't become a single point of failure under load. |
| **Configuration centralization** | All settings (API key, model list, thresholds, email, sheet ID) are in a single `CONFIG` object at the top of `Code.gs`. No magic numbers scattered through code. |
| **Fault tolerance** | Every operation (file extraction, AI call, sheet save, email, calendar) is wrapped in independent `try/catch`. A failure in one never blocks the others — the system degrades gracefully. |
| **Modular functions** | Each function does one thing: `extractText()`, `callAI()`, `saveToSheet()`, `triggerAutomation()`. Easy to modify, test, or replace individually. |

### Scaling Limitations & Mitigations

| Limitation | Scope | Mitigation |
|---|---|---|
| Apps Script execution time | 6 minutes per call | Resume processing typically completes in 15–30 seconds. Multi-file processing is sequential — each file gets its own execution window. |
| Apps Script daily quotas | ~90 min total runtime/day (free tier) | Sufficient for ~200+ screenings per day. For higher volume, upgrade to Google Workspace. |
| Google Sheets row limit | ~10 million cells | A single sheet can hold 100,000+ screening records before reaching limits. Archive old data periodically. |
| Free AI model rate limits | ~20 requests/minute per model | 4-model fallback provides ~80 req/min effective capacity. For enterprise scale, switch to a paid API key. |
| Single-sheet data store | No complex queries | For enterprise use, migrate to a proper database (Cloud SQL/Firestore) via `UrlFetchApp`. The modular `saveToSheet()` function can be swapped without touching other code. |

### Path to Enterprise Scale

If the system needed to handle 1000+ users:

1. **Replace Google Sheets** with Cloud Firestore for real-time, scalable data storage
2. **Add authentication** via Google Sign-In to track which recruiter ran which screening
3. **Switch to paid AI model** (e.g., GPT-4o or Claude) for higher rate limits and better accuracy
4. **Add caching** — store AI results for duplicate resume+JD pairs to avoid redundant API calls
5. **Migrate to Cloud Run** — containerize the backend for unlimited concurrency and execution time

---

*This project demonstrates that production-quality AI applications can be built entirely within the Google Workspace ecosystem, using free AI models and zero-cost infrastructure — while maintaining a clear path to enterprise-grade scalability.*
