// ============================================================
// AI-Powered Smart Recruitment Screener — Code.gs
// Google Apps Script Backend
// ============================================================

// ─── CONFIGURATION ──────────────────────────────────────────
const CONFIG = {
  SHEET_NAME: "Candidates",
  // OpenRouter free API — get key at https://openrouter.ai (free tier available)
  AI_API_URL: "https://openrouter.ai/api/v1/chat/completions",
  AI_API_KEY: "YOUR_OPENROUTER_API_KEY_HERE",
  AI_MODELS: [
    "google/gemma-4-31b-it:free",
    "openai/gpt-oss-120b:free",
    "nvidia/llama-3.1-nemotron-nano-12b-v2:free",
    "google/gemma-3-27b-it:free",
    "nvidia/nemotron-3-super:free",
    "minimax/minimax-m2.5:free",
    "inclusionai/ling-2.6-flash:free",
    "nvidia/nemotron-nano-9b-v2:free"
  ],
  MAX_FILE_SIZE_BYTES: 5 * 1024 * 1024, // 5 MB
  ALLOWED_MIME_TYPES: [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ],
  HIGH_SCORE_THRESHOLD: 80,
  // If you want email automation, set a recruiter email here
  RECRUITER_EMAIL: "aashishkumards123@gmail.com",
  // Column indices (1-based)
  COLS: {
    CANDIDATE_NAME: 1,
    MATCH_SCORE: 2,
    MISSING_SKILLS: 3,
    SUMMARY: 4,
    TIMESTAMP: 5,
    FILE_NAME: 6
  }
};

// ─── ENTRY POINT ────────────────────────────────────────────
function doGet() {
  return HtmlService.createTemplateFromFile("index")
    .evaluate()
    .setTitle("AI Recruitment Screener")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

// Include helper for HTML templating
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// ─── MAIN ORCHESTRATOR ──────────────────────────────────────
/**
 * processResume — called from frontend via google.script.run
 * @param {string} fileDataBase64 - Base64-encoded file content
 * @param {string} mimeType       - MIME type of the uploaded file
 * @param {string} fileName       - Original file name
 * @param {string} jobDescription - The job description text
 * @returns {Object} result object
 */
function processResume(fileDataBase64, mimeType, fileName, jobDescription) {
  try {
    // 1. Validate inputs
    _validateInputs(fileDataBase64, mimeType, fileName, jobDescription);

    // 2. Decode and check file size
    const fileBytes = Utilities.base64Decode(fileDataBase64);
    if (fileBytes.length > CONFIG.MAX_FILE_SIZE_BYTES) {
      throw new Error("File size exceeds 5 MB limit. Please upload a smaller file.");
    }

    // 3. Extract text from file
    const resumeText = extractText(fileBytes, mimeType, fileName);
    if (!resumeText || resumeText.trim().length < 20) {
      throw new Error("Could not extract meaningful text from the resume. The file may be corrupted, image-based, or empty.");
    }

    // 4. Call AI API
    const aiResult = callAI(resumeText, jobDescription);

    // 4b. Fallback: extract email from resume text using regex if AI missed it
    if (!aiResult.candidate_email) {
      const emailMatch = resumeText.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/);
      if (emailMatch) {
        aiResult.candidate_email = emailMatch[0].trim();
        Logger.log("Email extracted via regex fallback: " + aiResult.candidate_email);
      }
    }

    // 5. Save to Google Sheets
    const sheetError = saveToSheet(aiResult, fileName);

    // 6. Trigger automation if score is high enough (recruiter + candidate emails)
    if (aiResult.match_score >= CONFIG.HIGH_SCORE_THRESHOLD) {
      triggerAutomation(aiResult, fileName);
      if (aiResult.candidate_email) {
        _sendCandidateEmail(aiResult);
      }
    }

    return { success: true, data: aiResult, sheetError: sheetError || null };
  } catch (e) {
    Logger.log("processResume ERROR: " + e.message);
    return { success: false, error: e.message };
  }
}

// ─── INPUT VALIDATION ───────────────────────────────────────
function _validateInputs(fileDataBase64, mimeType, fileName, jobDescription) {
  if (!fileDataBase64 || fileDataBase64.trim() === "") {
    throw new Error("No file data received. Please select a file.");
  }
  if (!CONFIG.ALLOWED_MIME_TYPES.includes(mimeType)) {
    throw new Error("Unsupported file type: " + mimeType + ". Please upload a PDF, DOC, or DOCX file.");
  }
  if (!jobDescription || jobDescription.trim().length < 20) {
    throw new Error("Job description is too short. Please provide a meaningful job description (at least 20 characters).");
  }
  if (!fileName || fileName.trim() === "") {
    throw new Error("File name is missing.");
  }
}

// ─── TEXT EXTRACTION ────────────────────────────────────────
/**
 * extractText — converts file bytes to plain text via Drive REST API
 * Uses UrlFetchApp + OAuth token so no Advanced Services are needed.
 * @param {Byte[]} fileBytes
 * @param {string} mimeType
 * @param {string} fileName
 * @returns {string} extracted text
 */
function extractText(fileBytes, mimeType, fileName) {
  let uploadedFileId = null;
  let convertedDocId = null;

  try {
    // 1. Upload file to Drive
    const blob = Utilities.newBlob(fileBytes, mimeType, fileName);
    const uploadedFile = DriveApp.createFile(blob);
    uploadedFileId = uploadedFile.getId();

    // 2. Copy file as Google Doc (triggers Drive's built-in conversion / OCR)
    convertedDocId = _copyAsGoogleDoc(uploadedFileId, fileName, mimeType);

    // 3. Read converted Google Doc text
    const doc = DocumentApp.openById(convertedDocId);
    const text = doc.getBody().getText();

    return text;
  } catch (e) {
    Logger.log("extractText ERROR: " + e.message);
    throw new Error("Failed to extract text from resume: " + e.message);
  } finally {
    // Always clean up temp files
    try { if (uploadedFileId) DriveApp.getFileById(uploadedFileId).setTrashed(true); } catch (_) {}
    try { if (convertedDocId) DriveApp.getFileById(convertedDocId).setTrashed(true); } catch (_) {}
  }
}

/**
 * _copyAsGoogleDoc — uses Drive REST API v3 via UrlFetchApp to copy
 * a file as a Google Doc (with OCR for PDFs). No Advanced Service needed.
 * @returns {string} the ID of the converted Google Doc
 */
function _copyAsGoogleDoc(fileId, fileName, mimeType) {
  const token = ScriptApp.getOAuthToken();
  const url = "https://www.googleapis.com/drive/v3/files/" + fileId + "/copy";

  const metadata = {
    name: "temp_convert_" + fileName,
    mimeType: "application/vnd.google-apps.document"
  };

  const options = {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + token },
    payload: JSON.stringify(metadata),
    muteHttpExceptions: true
  };

  // For PDFs, add OCR parameters
  let fetchUrl = url;
  if (mimeType === "application/pdf") {
    fetchUrl += "?ocrLanguage=en";
  }

  let response = UrlFetchApp.fetch(fetchUrl, options);
  let code = response.getResponseCode();

  // Retry on rate limit / quota errors (403, 429)
  if (code === 403 || code === 429) {
    Logger.log("Drive API quota hit (HTTP " + code + "), waiting 10 seconds...");
    Utilities.sleep(10000);
    response = UrlFetchApp.fetch(fetchUrl, options);
    code = response.getResponseCode();
    
    if (code === 403 || code === 429) {
      Logger.log("Drive API still throttled, waiting 20 more seconds...");
      Utilities.sleep(20000);
      response = UrlFetchApp.fetch(fetchUrl, options);
      code = response.getResponseCode();
    }
  }

  if (code !== 200) {
    Logger.log("Drive copy API error: " + code + " — " + response.getContentText().substring(0, 300));
    throw new Error("Drive file conversion failed (HTTP " + code + "). Please try again in a minute.");
  }

  const result = JSON.parse(response.getContentText());
  return result.id;
}

// ─── AI INTEGRATION ─────────────────────────────────────────
/**
 * callAI — sends resume + JD to OpenRouter free model
 * Implements 1 retry on invalid JSON
 * @returns {Object} parsed AI result
 */
function callAI(resumeText, jobDescription) {
  const prompt = _buildPrompt(resumeText, jobDescription);

  // First attempt
  let rawResponse = _sendAIRequest(prompt);
  let parsed = validateJSON(rawResponse);

  if (!parsed) {
    Logger.log("First AI attempt returned invalid JSON. Retrying...");
    // Retry with a stricter prompt
    const retryPrompt = _buildRetryPrompt(resumeText, jobDescription, rawResponse);
    rawResponse = _sendAIRequest(retryPrompt);
    parsed = validateJSON(rawResponse);
  }

  if (!parsed) {
    throw new Error("AI returned invalid JSON after 2 attempts. Raw response: " + rawResponse.substring(0, 200));
  }

  // Sanitize and normalize the result
  return _sanitizeAIResult(parsed);
}

function _buildPrompt(resumeText, jobDescription) {
  return `You are a professional HR screening assistant. Analyze the resume against the job description and respond with ONLY a valid JSON object — no explanations, no markdown, no code blocks, no extra text.

RESUME TEXT:
"""
${resumeText.substring(0, 4000)}
"""

JOB DESCRIPTION:
"""
${jobDescription.substring(0, 2000)}
"""

INSTRUCTIONS:
- Extract the candidate's full name from the resume. If not found, use "Unknown Candidate".
- Extract the candidate's email address from the resume. Look for patterns like name@domain.com. If not found, use "".
- Calculate a match_score from 0 to 100 based on skills, experience, and qualifications alignment.
- List specific skills or qualifications mentioned in the job description that are MISSING from the resume.
- Write a professional 2-3 sentence summary of the candidate's fit.

RESPOND WITH ONLY THIS JSON (no other text, no markdown, no \`\`\`):
{"candidate_name":"<name>","candidate_email":"<email or empty string>","match_score":<integer 0-100>,"missing_skills":["<skill1>","<skill2>"],"summary":"<2-3 sentences>"}`;
}

function _buildRetryPrompt(resumeText, jobDescription, previousBadResponse) {
  return `Your previous response was not valid JSON. You MUST respond with ONLY a JSON object.

Previous bad response (DO NOT repeat this format): "${previousBadResponse.substring(0, 100)}..."

Resume (first 2000 chars): ${resumeText.substring(0, 2000)}
Job Description (first 1000 chars): ${jobDescription.substring(0, 1000)}

You MUST respond with ONLY this exact JSON structure, nothing else:
{"candidate_name":"<full name or Unknown Candidate>","candidate_email":"<email or empty>","match_score":<number 0-100>,"missing_skills":["<skill>"],"summary":"<brief summary>"}`;
}

function _sendAIRequest(prompt) {
  const models = CONFIG.AI_MODELS;
  let lastError = "";

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    Logger.log("Trying model " + (i + 1) + "/" + models.length + ": " + model);

    const payload = {
      model: model,
      messages: [
        {
          role: "system",
          content: "You are a JSON-only AI. You NEVER respond with anything except valid JSON. No explanations, no markdown, no code blocks."
        },
        {
          role: "user",
          content: prompt
        }
      ],
      temperature: 0.1,
      max_tokens: 512
    };

    const options = {
      method: "post",
      contentType: "application/json",
      headers: {
        "Authorization": "Bearer " + CONFIG.AI_API_KEY,
        "HTTP-Referer": "https://script.google.com",
        "X-Title": "AI Recruitment Screener"
      },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    };

    try {
      const response = UrlFetchApp.fetch(CONFIG.AI_API_URL, options);
      const responseCode = response.getResponseCode();
      const responseText = response.getContentText();

      Logger.log("Model " + model + " responded: HTTP " + responseCode);

      // If rate limited or bad request, try next model immediately
      if (responseCode === 429 || responseCode === 400) {
        Logger.log("Model " + model + " unavailable (HTTP " + responseCode + "), trying next...");
        lastError = "Model " + model + " returned HTTP " + responseCode;
        if (i < models.length - 1) {
          Utilities.sleep(2000); // Brief pause before trying next
        }
        continue;
      }

      if (responseCode !== 200) {
        lastError = "HTTP " + responseCode;
        continue;
      }

      // Parse the successful response
      const json = JSON.parse(responseText);
      let content = null;

      if (json.choices && json.choices[0]) {
        const choice = json.choices[0];
        if (choice.message && choice.message.content) {
          content = choice.message.content;
        } else if (choice.text) {
          content = choice.text;
        }
      }
      if (!content && json.output) content = json.output;
      if (!content && json.result) content = json.result;
      if (!content && json.response) content = json.response;

      if (!content) {
        Logger.log("Model " + model + " returned no content, trying next...");
        lastError = "Model " + model + " returned empty response";
        continue;
      }

      Logger.log("Success with model: " + model);
      return content.trim();

    } catch (e) {
      Logger.log("Model " + model + " error: " + e.message);
      lastError = e.message;
      continue;
    }
  }

  // All models failed
  throw new Error("All AI models failed. Last error: " + lastError + ". Please try again in a few minutes.");
}

// ─── JSON VALIDATION ────────────────────────────────────────
/**
 * validateJSON — extracts and validates the AI JSON response
 * Handles cases where AI wraps JSON in markdown code blocks
 * @returns {Object|null} parsed object or null if invalid
 */
function validateJSON(rawText) {
  if (!rawText || typeof rawText !== "string") return null;

  let text = rawText.trim();

  // Strip markdown code fences if present
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();

  // Try to find JSON object in the text
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;

  try {
    const parsed = JSON.parse(jsonMatch[0]);

    // Validate required fields
    if (typeof parsed.candidate_name !== "string") return null;
    if (typeof parsed.match_score !== "number") return null;
    if (!Array.isArray(parsed.missing_skills)) return null;
    if (typeof parsed.summary !== "string") return null;

    return parsed;
  } catch (e) {
    Logger.log("JSON parse error: " + e.message + " | Text: " + text.substring(0, 100));
    return null;
  }
}

function _sanitizeAIResult(parsed) {
  // Validate email format
  let email = String(parsed.candidate_email || "").trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    email = ""; // Invalid email, discard
  }

  return {
    candidate_name: String(parsed.candidate_name || "Unknown Candidate").trim().substring(0, 100),
    candidate_email: email.substring(0, 100),
    match_score: Math.max(0, Math.min(100, Math.round(Number(parsed.match_score) || 0))),
    missing_skills: (parsed.missing_skills || [])
      .filter(s => typeof s === "string" && s.trim().length > 0)
      .map(s => s.trim().substring(0, 50))
      .slice(0, 20),
    summary: String(parsed.summary || "No summary available.").trim().substring(0, 1000)
  };
}

// ─── DATA STORAGE ───────────────────────────────────────────
/**
 * saveToSheet — stores result in the configured Google Sheet
 */
function saveToSheet(result, fileName) {
  try {
    Logger.log("saveToSheet called for: " + result.candidate_name);
    const ss = SpreadsheetApp.openById("1pRYpgvm17pM5Hx-mYVXXGTXXI1kGkq3jqgjm5e_xYwI");
    Logger.log("Spreadsheet opened successfully");
    let sheet = ss.getSheetByName(CONFIG.SHEET_NAME);

    // Create sheet with headers if it doesn't exist
    if (!sheet) {
      Logger.log("Creating new Candidates sheet...");
      sheet = ss.insertSheet(CONFIG.SHEET_NAME);
      sheet.appendRow([
        "Candidate Name",
        "Match Score",
        "Missing Skills",
        "Summary",
        "Timestamp",
        "File Name"
      ]);
      const headerRange = sheet.getRange(1, 1, 1, 6);
      headerRange.setBackground("#1a1a2e").setFontColor("#ffffff").setFontWeight("bold");
      sheet.setFrozenRows(1);
    }

    const timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm:ss");

    sheet.appendRow([
      result.candidate_name,
      result.match_score,
      result.missing_skills.join(", "),
      result.summary,
      timestamp,
      fileName
    ]);

    Logger.log("Successfully saved to sheet: " + result.candidate_name);
    return null; // success
  } catch (e) {
    Logger.log("saveToSheet ERROR: " + e.message);
    return "Sheet save failed: " + e.message; // return error to frontend
  }
}

/**
 * testSheetAccess — diagnostic function, run this manually from the script editor
 * to verify the sheet is accessible.
 */
function testSheetAccess() {
  try {
    const ss = SpreadsheetApp.openById("1pRYpgvm17pM5Hx-mYVXXGTXXI1kGkq3jqgjm5e_xYwI");
    Logger.log("Sheet name: " + ss.getName());
    const sheets = ss.getSheets();
    Logger.log("Tabs: " + sheets.map(s => s.getName()).join(", "));
    
    let sheet = ss.getSheetByName("Candidates");
    if (!sheet) {
      sheet = ss.insertSheet("Candidates");
      sheet.appendRow(["Candidate Name", "Match Score", "Missing Skills", "Summary", "Timestamp", "File Name"]);
      Logger.log("Created Candidates tab with headers");
    }
    
    // Test write
    sheet.appendRow(["TEST Candidate", 85, "React, Node.js", "This is a test row.", new Date().toISOString(), "test.pdf"]);
    Logger.log("Test row written successfully! Check the sheet.");
  } catch (e) {
    Logger.log("TEST FAILED: " + e.message);
  }
}

// ─── HISTORY RETRIEVAL ──────────────────────────────────────
/**
 * getHistory — fetches all rows from Google Sheets for history table
 * @returns {Object} success/error with data array
 */
function getHistory() {
  try {
    Logger.log("getHistory called");
    var ss = null;
    
    // Try bound spreadsheet first, then openById
    try {
      ss = SpreadsheetApp.getActiveSpreadsheet();
      Logger.log("getHistory: using getActiveSpreadsheet: " + (ss ? ss.getName() : "null"));
    } catch(e1) {
      Logger.log("getHistory: getActiveSpreadsheet failed: " + e1.message);
    }
    
    if (!ss) {
      ss = SpreadsheetApp.openById("1pRYpgvm17pM5Hx-mYVXXGTXXI1kGkq3jqgjm5e_xYwI");
      Logger.log("getHistory: using openById: " + ss.getName());
    }
    
    var allSheets = ss.getSheets().map(function(s) { return s.getName(); });
    Logger.log("getHistory: tabs: " + allSheets.join(", "));
    
    var sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
    
    if (!sheet) {
      Logger.log("getHistory: Candidates sheet not found");
      return { success: true, data: [], debug: "Tab '" + CONFIG.SHEET_NAME + "' not found. Available: " + allSheets.join(", ") };
    }

    var lastRow = sheet.getLastRow();
    Logger.log("getHistory: lastRow = " + lastRow);
    
    if (lastRow < 2) {
      return { success: true, data: [], debug: "Sheet has only " + lastRow + " row(s)" };
    }

    var data = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
    Logger.log("getHistory: found " + data.length + " data rows");

    var rows = [];
    for (var i = 0; i < data.length; i++) {
      rows.push({
        candidate_name: data[i][0] || "",
        match_score: data[i][1] || 0,
        missing_skills: data[i][2] || "",
        summary: data[i][3] || "",
        timestamp: String(data[i][4] || ""),
        file_name: data[i][5] || ""
      });
    }

    rows.reverse();
    Logger.log("getHistory: returning " + rows.length + " rows");
    return { success: true, data: rows };
  } catch (e) {
    Logger.log("getHistory ERROR: " + e.message);
    return { success: false, error: e.message, data: [] };
  }
}

// ─── AUTOMATION ─────────────────────────────────────────────
/**
 * triggerAutomation — sends notification email when match_score > 80
 */
function triggerAutomation(result, fileName) {
  try {
    // ── 1. Email to RECRUITER ──
    const recruiterSubject = `🎯 High-Match Candidate: ${result.candidate_name} (${result.match_score}% match)`;
    const recruiterBody = `
Hi Recruiter,

A high-scoring candidate has been identified by the AI Recruitment Screener.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
CANDIDATE REPORT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

👤 Name:         ${result.candidate_name}
📧 Email:        ${result.candidate_email || "Not found in resume"}
📊 Match Score:  ${result.match_score}%
📄 Resume File:  ${fileName}

📝 Summary:
${result.summary}

${result.missing_skills.length > 0 ?
  "⚠️ Missing Skills:\n• " + result.missing_skills.join("\n• ") :
  "✅ No significant skill gaps identified."}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Action Required: Please review this candidate's resume and schedule an interview.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

This email was generated automatically by the AI Recruitment Screener.
    `.trim();

    GmailApp.sendEmail(CONFIG.RECRUITER_EMAIL, recruiterSubject, recruiterBody);
    Logger.log("Recruiter email sent for: " + result.candidate_name);

    // ── 2. Email to CANDIDATE (if email was extracted from resume) ──
    if (result.candidate_email) {
      _sendCandidateEmail(result);
    } else {
      Logger.log("No candidate email found in resume — skipping candidate notification.");
    }

    // ── 3. Create Calendar event ──
    _createCalendarEvent(result);
  } catch (e) {
    Logger.log("triggerAutomation ERROR (non-fatal): " + e.message);
  }
}

/**
 * _sendCandidateEmail — sends a recruitment interest email to the candidate
 */
function _sendCandidateEmail(result) {
  try {
    const subject = `🎉 We're Interested! Your Profile Matched ${result.match_score}% for Our Open Role`;
    const body = `
Dear ${result.candidate_name},

Thank you for your application! We have reviewed your resume using our AI-powered screening system and are pleased to inform you that your profile is an excellent match for our open position.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
YOUR SCREENING RESULTS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

📊 Match Score:  ${result.match_score}% — ${result.match_score >= 90 ? "Outstanding Match!" : "Excellent Match!"}

📝 Assessment:
${result.summary}

${result.missing_skills.length > 0 ?
  "📚 Areas for Growth:\n• " + result.missing_skills.join("\n• ") + "\n\nDon't worry — these are not dealbreakers! We value potential and willingness to learn." :
  "✅ Your skills perfectly align with our requirements!"}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
NEXT STEPS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Our recruitment team will reach out to you shortly to schedule an interview. Please keep an eye on your inbox.

If you have any questions in the meantime, feel free to reply to this email.

We look forward to speaking with you!

Best regards,
Recruitment Team
AI Recruitment Screener
    `.trim();

    GmailApp.sendEmail(result.candidate_email, subject, body);
    Logger.log("Candidate email sent to: " + result.candidate_email);
  } catch (e) {
    Logger.log("Candidate email failed (non-fatal): " + e.message);
  }
}

function _createCalendarEvent(result) {
  try {
    const calendar = CalendarApp.getDefaultCalendar();
    const startTime = new Date();
    startTime.setDate(startTime.getDate() + 3); // 3 days from now
    startTime.setHours(10, 0, 0, 0); // 10:00 AM

    const endTime = new Date(startTime);
    endTime.setHours(10, 30, 0, 0); // 30-minute interview slot

    calendar.createEvent(
      `Interview: ${result.candidate_name} (${result.match_score}% match)`,
      startTime,
      endTime,
      {
        description: `AI-recommended interview.\n\nMatch Score: ${result.match_score}%\n\nSummary: ${result.summary}\n\nMissing Skills: ${result.missing_skills.join(", ") || "None"}`,
        color: CalendarApp.EventColor.GREEN
      }
    );
    Logger.log("Calendar event created for: " + result.candidate_name);
  } catch (e) {
    Logger.log("Calendar event creation failed (non-fatal): " + e.message);
  }
}
