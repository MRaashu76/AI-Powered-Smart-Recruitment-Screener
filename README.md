# AI-Powered Smart Recruitment Screener

> A production-ready resume screening system built entirely on Google Workspace — no paid APIs, no backend servers, no React.

**Live App:** [https://script.google.com/macros/s/AKfycbxVrqu-wsoBy29Ea8qjIAquKkNiDBDwrR9_Svs0ctiDlTxue7A9LkmdWcokRH4ND1s9_Q/exec](https://script.google.com/macros/s/AKfycbxVrqu-wsoBy29Ea8qjIAquKkNiDBDwrR9_Svs0ctiDlTxue7A9LkmdWcokRH4ND1s9_Q/exec)

---

## 📁 Project File Structure

```
resume/
├── Code.gs            ← Google Apps Script backend (all server logic)
├── index.html         ← Main HTML template (served as web app)
├── styles.html        ← All CSS (dark + orange theme)
├── script.html        ← All JavaScript (drag-drop, API calls, rendering)
├── appsscript.json    ← Apps Script manifest (OAuth scopes)
├── .clasp.json        ← clasp CLI config (for VS Code deployment)
└── README.md          ← This file
```

---

## 🏗️ System Architecture

```
Browser (index.html + styles.html + script.html)
       │  google.script.run (async RPC)
       ▼
Google Apps Script (Code.gs)
   ├── processResume()      ← Orchestrates the full pipeline
   ├── extractText()        ← Drive REST API v3 → Google Doc → plain text
   ├── callAI()             ← OpenRouter REST API → Gemma 4 31B (free)
   ├── validateJSON()       ← Parses + validates AI output, strips markdown
   ├── saveToSheet()        ← Appends to Google Sheets "Candidates" tab
   └── triggerAutomation()  ← GmailApp email + CalendarApp event (score > 80)
```

**Why this stack?**
| Technology | Reason |
|---|---|
| Google Apps Script | Free, serverless, built-in Drive/Sheets/Gmail/Calendar APIs |
| OpenRouter (Gemma 4 free) | Truly free inference tier, no credit card, high quality |
| Google Sheets | Free database, readable by non-technical recruiters |
| Vanilla JS | No build step, runs instantly inside Apps Script HtmlService |
| GmailApp / CalendarApp | Zero-config automation within Google Workspace |

> **Note:** Text extraction uses the **Drive REST API v3** via `UrlFetchApp` + OAuth token. No Advanced Services need to be enabled — everything works out of the box.

---

## 🚀 Deployment Guide (Step by Step)

### Step 1 — Get a Free OpenRouter API Key

1. Go to **https://openrouter.ai** and sign up (free, no credit card)
2. Navigate to **Keys → Create Key**
3. Copy your key — it looks like `sk-or-v1-xxxx...`
4. Open `Code.gs` and replace:
   ```js
   AI_API_KEY: "YOUR_OPENROUTER_API_KEY_HERE",
   ```
   with your actual key.

> **Free model used:** `google/gemma-4-31b-it:free`  
> This is Google's Gemma 4 model, available for free on OpenRouter with rate limits only.

### Step 2 — Enable the Apps Script API

1. Go to **https://script.google.com/home/usersettings**
2. Toggle **Google Apps Script API** → **ON**

### Step 3 — Create & Deploy via clasp (Recommended)

```bash
# Install clasp globally
npm install -g @google/clasp

# Login to Google (opens browser for OAuth)
clasp login

# Create a new Apps Script project bound to a Sheet
clasp create --title "AI Recruitment Screener" --type sheets --rootDir ./

# Push all files to the project
clasp push --force

# Deploy as web app
clasp deploy --description "v1.0"
```

Then go to the **Apps Script editor** to configure the web app deployment:
1. Open: `https://script.google.com/d/YOUR_SCRIPT_ID/edit`
2. Click **Deploy → New deployment** (or **Manage deployments**)
3. Click the ⚙️ gear → **Web app**
4. Set **Execute as:** `Me` and **Who has access:** `Anyone`
5. Click **Deploy** → authorize permissions when prompted
6. Copy the **Web App URL** — that's your live application

### Alternative: Manual Deployment (via browser)

1. Go to **https://script.google.com** → **New Project**
2. Delete the default `Code.gs` content, paste in `Code.gs`
3. Create 3 HTML files (**File → New → HTML file**):
   - `index` → paste `index.html`
   - `styles` → paste `styles.html`
   - `script` → paste `script.html`
4. Click **Project Settings** → check **Show `appsscript.json`** → paste manifest
5. Deploy as Web App (see Step 3 above)

### Step 4 — Configure Automation Email

In `Code.gs`, update:
```js
RECRUITER_EMAIL: "your-email@gmail.com",
```
Replace with the email that should receive high-score candidate alerts.

### Step 5 — Grant Required Permissions

On first run, Apps Script will ask you to authorize:
- **Google Drive** — to upload and convert resume files
- **Google Sheets** — to read/write candidate data
- **Gmail** — to send recruiter notification emails
- **Google Calendar** — to create interview events
- **External requests** — to call the OpenRouter AI API

Click **Allow** for all. These permissions are only granted to your Google account.

---

## 🤖 AI Integration Details

### API Used: OpenRouter → Google Gemma 4 31B IT (Free)

| Property | Value |
|---|---|
| Endpoint | `https://openrouter.ai/api/v1/chat/completions` |
| Model | `google/gemma-4-31b-it:free` |
| Auth | `Authorization: Bearer sk-or-v1-...` |
| Format | OpenAI-compatible JSON |
| Temperature | `0.1` (low = deterministic, consistent JSON) |
| Max tokens | `512` |

### Example Request

```json
POST https://openrouter.ai/api/v1/chat/completions
{
  "model": "google/gemma-4-31b-it:free",
  "messages": [
    {
      "role": "system",
      "content": "You are a JSON-only AI. You NEVER respond with anything except valid JSON."
    },
    {
      "role": "user",
      "content": "Analyze this resume against the job description and return ONLY JSON..."
    }
  ],
  "temperature": 0.1,
  "max_tokens": 512
}
```

### Example Response

```json
{
  "candidate_name": "Jane Doe",
  "match_score": 87,
  "missing_skills": ["GraphQL", "Kubernetes"],
  "summary": "Jane has 6 years of full-stack experience with strong React and Node.js skills. She meets most of the role requirements but lacks cloud-native tooling experience."
}
```

### Rate Limit Handling

Free models on OpenRouter have rate limits. The system handles this with:
- **Automatic triple retry** — waits 30 seconds between each attempt
- **Graceful error messages** — tells the user to wait and try again
- If all 3 attempts fail, the user sees a clear message

---

## ⚠️ Error Handling Matrix

| Scenario | Handled In | User Sees |
|---|---|---|
| Wrong file type | Frontend + Backend | Alert: "Unsupported file type" |
| File > 5 MB | Frontend + Backend | Alert: "File too large" |
| Empty / corrupted resume | Backend `extractText()` | Error card: "Could not extract text" |
| AI returns non-JSON | `validateJSON()` + retry | Automatic retry; error card if retry fails |
| AI API rate limited (429) | `_sendAIRequest()` auto-retry | Auto-waits 30s and retries up to 3 times |
| AI API down / error | `_sendAIRequest()` | Error card: "AI API returned HTTP..." |
| Sheet write fails | `saveToSheet()` catch | Logged only — result still shown to user |
| Calendar creation fails | `_createCalendarEvent()` catch | Logged only — non-fatal |
| Network error | `callBackend()` Promise reject | Error card with message |

---

## 📊 Google Sheets Schema

Sheet name: **Candidates**

| Column | Content |
|---|---|
| A | Candidate Name |
| B | Match Score (0–100) |
| C | Missing Skills (comma-separated) |
| D | Summary |
| E | Timestamp (yyyy-MM-dd HH:mm:ss) |
| F | File Name |

---

## ⚡ Automation Logic

Triggered automatically when `match_score >= 80`:

1. **Email** — `GmailApp.sendEmail()` sends a formatted report to `RECRUITER_EMAIL`
2. **Calendar** — `CalendarApp.createEvent()` creates a 30-minute "Interview" slot 3 days from the scan date at 10:00 AM

Both are non-fatal — if either fails (e.g. Calendar permissions), the error is logged but does not affect the screener result.

---

## 🎨 Design

The UI uses a **dark theme with bold orange accents** inspired by modern event/entertainment websites:
- Deep black/brown background (`#0a0806`)
- Vibrant orange accents (`#ff4d00` → `#ff6a1a`)
- Animated gradient orbs in the background
- Glassmorphism cards with warm-toned borders
- Color-coded score badges (green > 80, amber > 50, red < 50)
- Micro-animations on cards, buttons, and progress steps

---

## 🔮 Future Improvements

- **Multi-language resume support** — set `ocrLanguage` parameter dynamically
- **Bulk export** — add a "Download CSV" button reading from Sheets
- **Candidate ranking** — sort all results by score with a leaderboard view
- **ATS integration** — POST results to an external ATS via Webhook using `UrlFetchApp`
- **Custom scoring weights** — let recruiters set importance weights per skill category
- **Model selector** — UI dropdown to switch between free models (Gemma, Llama, etc.)

---

## 🛠️ Using clasp in VS Code

```bash
# Install
npm install -g @google/clasp

# Login (opens browser)
clasp login

# Push local files to Apps Script
clasp push --force

# Pull latest from Apps Script
clasp pull

# Deploy (creates a new version)
clasp deploy --description "v1.0"

# Update an existing deployment
clasp deploy -i DEPLOYMENT_ID -d "v1.1 - description"

# List all deployments
clasp deployments
```

> **Note:** clasp treats `.html` files as HtmlService templates. The `index.html`, `styles.html`, and `script.html` files push correctly without any renaming.

---

## 🔑 Quick Configuration Checklist

```
[x] Replace AI_API_KEY in Code.gs with your OpenRouter key
[x] Set RECRUITER_EMAIL in Code.gs to your recruiter's address
[x] Install clasp and push files to Apps Script
[x] Deploy as Web App with "Anyone" access
[x] Authorize all permissions on first run
[ ] Test with a sample PDF resume
```

> **No Advanced Services needed!** Text extraction uses the Drive REST API v3 directly via `UrlFetchApp` — no need to enable Drive API in the Services panel.
