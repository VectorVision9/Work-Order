// =========================================================
// E-OFFICE — Surveys / Report Collection & Bulk CSV Import
// =========================================================

// =========================================================
// 1. SINGLE EXPORT HELPER (Browser download; Android wraps later)
// =========================================================
function saveOrShareFile(blob, filename, mimeType) {
  const safeBlob = blob instanceof Blob
    ? blob
    : new Blob([blob], { type: mimeType || 'application/octet-stream' });
  const url = URL.createObjectURL(safeBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'export';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

// =========================================================
// 2. PURE CSV PARSING & VALIDATION HELPERS (Unit-testable)
// =========================================================
function normalizeMobile10(raw) {
  if (raw === null || raw === undefined) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits;
}

function isValidEmailAddress(email) {
  if (!email) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email).trim());
}

function escapeCsvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function buildCsvContentWithBom(headers, rows) {
  const lines = [];
  if (headers && headers.length > 0) {
    lines.push(headers.map(escapeCsvCell).join(','));
  }
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

function parseCsvRows(rawText) {
  if (!rawText) return [];
  const text = String(rawText).replace(/^\uFEFF/, '');
  const matrix = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r') {
        if (text[i + 1] === '\n') i++;
        row.push(cell.trim());
        if (row.some(c => c !== '')) matrix.push(row);
        row = [];
        cell = '';
      } else if (ch === '\n') {
        row.push(cell.trim());
        if (row.some(c => c !== '')) matrix.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  row.push(cell.trim());
  if (row.some(c => c !== '')) matrix.push(row);

  if (matrix.length === 0) return [];

  // Detect optional header row
  const first = matrix[0].map(c => c.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const colIndex = { name: -1, mobile: -1, village: -1, block: -1, email: -1 };
  let headerHits = 0;

  first.forEach((h, idx) => {
    if (['name', 'fullname', 'employeename'].includes(h) && colIndex.name === -1) {
      colIndex.name = idx; headerHits++;
    } else if (['mobile', 'phone', 'mobileno', 'phonenumber', 'contact'].includes(h) && colIndex.mobile === -1) {
      colIndex.mobile = idx; headerHits++;
    } else if (['village', 'gram', 'panchayat', 'grampanchayat'].includes(h) && colIndex.village === -1) {
      colIndex.village = idx; headerHits++;
    } else if (['block', 'vikaskhand'].includes(h) && colIndex.block === -1) {
      colIndex.block = idx; headerHits++;
    } else if (['email', 'emailid', 'mail'].includes(h) && colIndex.email === -1) {
      colIndex.email = idx; headerHits++;
    }
  });

  const hasHeader = headerHits >= 2 && colIndex.name !== -1;
  const startIdx = hasHeader ? 1 : 0;
  const idxName = hasHeader ? colIndex.name : 0;
  const idxMobile = hasHeader ? colIndex.mobile : 1;
  const idxVillage = hasHeader ? colIndex.village : 2;
  const idxBlock = hasHeader ? colIndex.block : 3;
  const idxEmail = hasHeader ? colIndex.email : 4;

  const parsed = [];
  for (let r = startIdx; r < matrix.length; r++) {
    const cols = matrix[r];
    parsed.push({
      rowNumber: r + 1,
      name: (idxName >= 0 ? cols[idxName] : '') || '',
      mobileRaw: (idxMobile >= 0 ? cols[idxMobile] : '') || '',
      village: (idxVillage >= 0 ? cols[idxVillage] : '') || '',
      block: (idxBlock >= 0 ? cols[idxBlock] : '') || '',
      emailRaw: (idxEmail >= 0 ? cols[idxEmail] : '') || ''
    });
  }
  return parsed;
}

function validateEmployeeImportRows(parsedRows, options = {}) {
  const domain = String(options.domain || '').trim().toLowerCase().replace(/^@+/, '');
  const existingEmployees = options.existingEmployees || [];
  const pendingProfilesByEmail = options.pendingProfilesByEmail || {};

  const existingEmails = new Set();
  const existingMobiles = new Set();
  existingEmployees.forEach(e => {
    if (e.email) existingEmails.add(String(e.email).trim().toLowerCase());
    const m = normalizeMobile10(e.mobile);
    if (m.length === 10) existingMobiles.add(m);
  });

  const seenEmails = new Set();
  const seenMobiles = new Set();

  return (parsedRows || []).map((row) => {
    const name = String(row.name || '').trim();
    const mobile = normalizeMobile10(row.mobileRaw);
    const village = String(row.village || '').trim();
    const block = String(row.block || '').trim();
    const rawEmail = String(row.emailRaw || '').trim().toLowerCase();

    let resolvedEmail = rawEmail;
    let status = 'ready'; // 'ready' | 'retry_profile' | 'skip_existing' | 'invalid'
    let reason = '';

    if (!name) {
      status = 'invalid';
      reason = 'Missing name';
    } else if (mobile.length !== 10) {
      status = 'invalid';
      reason = mobile.length === 0 ? 'Missing mobile number' : `Mobile too short/invalid (${mobile.length} digits)`;
    } else {
      if (!resolvedEmail) {
        if (!domain) {
          status = 'invalid';
          reason = 'Blank email and no fallback domain entered';
        } else {
          resolvedEmail = `${mobile}@${domain}`;
        }
      }

      if (status === 'ready' && !isValidEmailAddress(resolvedEmail)) {
        status = 'invalid';
        reason = `Invalid email: ${resolvedEmail}`;
      }
    }

    if (status === 'ready') {
      if (seenMobiles.has(mobile)) {
        status = 'invalid';
        reason = 'Duplicate mobile in CSV';
      } else if (seenEmails.has(resolvedEmail)) {
        status = 'invalid';
        reason = 'Duplicate email in CSV';
      }
    }

    if (mobile.length === 10) seenMobiles.add(mobile);
    if (resolvedEmail) seenEmails.add(resolvedEmail);

    if (status === 'ready') {
      if (pendingProfilesByEmail[resolvedEmail]) {
        status = 'retry_profile';
        reason = 'Auth account created previously — ready to retry profile insert';
      } else if (existingEmails.has(resolvedEmail) || existingMobiles.has(mobile)) {
        status = 'skip_existing';
        reason = 'Already exists in employees';
      }
    }

    return {
      rowNumber: row.rowNumber,
      name,
      mobile,
      mobileRaw: row.mobileRaw,
      village,
      block,
      email: resolvedEmail,
      status,
      reason,
      userId: pendingProfilesByEmail[resolvedEmail]?.userId || null
    };
  });
}

function isRateLimitError(err) {
  if (!err) return false;
  const status = Number(err.status || err.statusCode || 0);
  const msg = String(err.message || err.code || '').toLowerCase();
  return status === 429 ||
    msg.includes('rate limit') ||
    msg.includes('over_request_rate_limit') ||
    msg.includes('over_email_send_rate_limit') ||
    msg.includes('too many requests');
}

function isAlreadyRegisteredError(err) {
  if (!err) return false;
  const msg = String(err.message || err.code || '').toLowerCase();
  return msg.includes('already registered') ||
    msg.includes('user_already_exists') ||
    msg.includes('already exists');
}

// =========================================================
// 3. BULK IMPORT EMPLOYEES MODAL CONTROLLER (Step 0)
// =========================================================
const csvImportState = {
  rows: [],
  running: false,
  stopRequested: false,
  pendingProfilesByEmail: {}, // email -> { userId } when signUp succeeded & profiles insert failed
  failures: []
};

function sleepMs(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function setCsvMsg(text, isErr = false, isOk = false) {
  const el = $('csv-msg');
  if (!el) return;
  el.textContent = text || '';
  el.className = 'msg' + (isErr ? ' err' : (isOk ? ' ok' : ''));
}

function openCsvImportModal() {
  const modal = $('csv-import-modal');
  if (!modal) return;
  if ($('csv-domain') && !$('csv-domain').value.trim()) {
    $('csv-domain').value = (typeof CONFIG !== 'undefined' && CONFIG.MOBILE_LOGIN_DOMAIN)
      ? CONFIG.MOBILE_LOGIN_DOMAIN
      : '';
  }
  if ($('csv-designation') && !$('csv-designation').value.trim()) {
    $('csv-designation').value = 'Panchayat Sahayak';
  }
  setCsvMsg('');
  modal.classList.remove('hidden');
}

function closeCsvImportModal() {
  if (csvImportState.running) {
    if (!confirm('Import is currently running. Stop the import and close?')) return;
    csvImportState.stopRequested = true;
  }
  $('csv-import-modal')?.classList.add('hidden');
}

function renderCsvPreviewTable() {
  const box = $('csv-preview-box');
  const summaryEl = $('csv-preview-summary');
  const tbody = $('csv-preview-tbody');
  const startBtn = $('csv-start-btn');
  const dlBtn = $('csv-download-failures-btn');
  if (!box || !tbody || !summaryEl) return;

  const rows = csvImportState.rows;
  if (rows.length === 0) {
    box.classList.add('hidden');
    if (startBtn) startBtn.classList.add('hidden');
    return;
  }

  let readyCount = 0;
  let retryProfileCount = 0;
  let createdCount = 0;
  let skippedCount = 0;
  let invalidOrFailedCount = 0;

  rows.forEach(r => {
    if (r.status === 'ready') readyCount++;
    else if (r.status === 'retry_profile') retryProfileCount++;
    else if (r.status === 'created') createdCount++;
    else if (r.status === 'skip_existing' || r.status === 'skipped_registered') skippedCount++;
    else invalidOrFailedCount++;
  });

  const actionableCount = readyCount + retryProfileCount;

  summaryEl.innerHTML = `
    <span class="csv-sum-chip">Total: <strong>${rows.length}</strong></span>
    <span class="csv-sum-chip is-ready">Ready: <strong>${readyCount}</strong></span>
    ${retryProfileCount > 0 ? `<span class="csv-sum-chip is-warn">Retry profile: <strong>${retryProfileCount}</strong></span>` : ''}
    ${createdCount > 0 ? `<span class="csv-sum-chip is-ok">Created: <strong>${createdCount}</strong></span>` : ''}
    <span class="csv-sum-chip is-skip">Skipped: <strong>${skippedCount}</strong></span>
    <span class="csv-sum-chip is-err">Invalid / Failed: <strong>${invalidOrFailedCount}</strong></span>
  `;

  const statusHtmlFor = (r) => {
    if (r.status === 'ready') return '<span class="csv-st csv-st-ready">Ready</span>';
    if (r.status === 'retry_profile') return `<span class="csv-st csv-st-warn">Retry profile</span><div class="csv-row-note">${escapeHtml(r.reason)}</div>`;
    if (r.status === 'created') return '<span class="csv-st csv-st-ok">Created</span>';
    if (r.status === 'skip_existing' || r.status === 'skipped_registered') {
      return `<span class="csv-st csv-st-skip">Skipped</span><div class="csv-row-note">${escapeHtml(r.reason)}</div>`;
    }
    return `<span class="csv-st csv-st-err">${r.status === 'profile_failed' ? 'Profile failed' : (r.status === 'failed' ? 'Failed' : 'Invalid')}</span><div class="csv-row-note">${escapeHtml(r.reason)}</div>`;
  };

  tbody.innerHTML = rows.map(r => `
    <tr>
      <td>${r.rowNumber}</td>
      <td>${escapeHtml(r.name || '—')}</td>
      <td>${escapeHtml(r.mobile || r.mobileRaw || '—')}</td>
      <td>${escapeHtml(r.village || '—')}</td>
      <td>${escapeHtml(r.block || '—')}</td>
      <td style="font-family:'IBM Plex Mono',monospace;font-size:11.5px;">${escapeHtml(r.email || '—')}</td>
      <td>${statusHtmlFor(r)}</td>
    </tr>
  `).join('');

  box.classList.remove('hidden');

  if (startBtn) {
    startBtn.classList.toggle('hidden', actionableCount === 0 || csvImportState.running);
    if (actionableCount > 0) {
      startBtn.textContent = (createdCount > 0 || retryProfileCount > 0 || csvImportState.failures.length > 0)
        ? `Resume Import (${actionableCount})`
        : `Start Import (${actionableCount})`;
    }
  }
  if (dlBtn) {
    dlBtn.classList.toggle('hidden', csvImportState.failures.length === 0);
  }
}

function previewCsvImport() {
  if (csvImportState.running) return;
  setCsvMsg('');
  const raw = ($('csv-paste-input')?.value || '').trim();
  const domain = ($('csv-domain')?.value || '').trim();
  const password = $('csv-temp-password')?.value || '';

  if (!raw) {
    setCsvMsg('Please upload a CSV file or paste rows first.', true);
    return;
  }
  if (password.length < 6) {
    setCsvMsg('Please enter a temporary password (at least 6 characters).', true);
    return;
  }

  const parsed = parseCsvRows(raw);
  if (parsed.length === 0) {
    setCsvMsg('No data rows found in the CSV input.', true);
    return;
  }

  csvImportState.rows = validateEmployeeImportRows(parsed, {
    domain,
    existingEmployees: employeesCache,
    pendingProfilesByEmail: csvImportState.pendingProfilesByEmail
  });
  csvImportState.failures = csvImportState.rows.filter(r => r.status === 'invalid');

  renderCsvPreviewTable();
  const ready = csvImportState.rows.filter(r => r.status === 'ready' || r.status === 'retry_profile').length;
  if (ready === 0) {
    setCsvMsg('No new accounts to create (all rows are either skipped or invalid).', true);
  } else {
    setCsvMsg(`Preview ready: ${ready} account(s) ready to process.`, false, true);
  }
}

function updateCsvProgressUi(done, total, label, statusText) {
  const wrap = $('csv-progress-wrap');
  const labelEl = $('csv-progress-label');
  const countsEl = $('csv-progress-counts');
  const fillEl = $('csv-progress-fill');
  const statusEl = $('csv-progress-status');
  if (!wrap) return;
  wrap.classList.remove('hidden');
  if (labelEl) labelEl.textContent = label || '';
  if (countsEl) countsEl.textContent = `${done} / ${total}`;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  if (fillEl) fillEl.style.width = `${pct}%`;
  if (statusEl) statusEl.textContent = statusText || '';
}

async function waitWithCountdown(seconds, reasonLabel) {
  for (let s = seconds; s > 0; s--) {
    if (csvImportState.stopRequested) return false;
    updateCsvProgressUi(
      csvImportState._done || 0,
      csvImportState._total || 1,
      'Paused for rate limit',
      `${reasonLabel} Waiting ${s}s before retrying...`
    );
    await sleepMs(1000);
  }
  return !csvImportState.stopRequested;
}

async function runCsvEmployeeImport() {
  if (csvImportState.running) return;
  const password = $('csv-temp-password')?.value || '';
  const designation = ($('csv-designation')?.value || '').trim() || 'Panchayat Sahayak';
  const domain = ($('csv-domain')?.value || '').trim();

  if (password.length < 6) {
    setCsvMsg('Temporary password must be at least 6 characters.', true);
    return;
  }

  // Re-validate against latest employeesCache and pending profile retries for safe resume
  const raw = ($('csv-paste-input')?.value || '').trim();
  if (raw) {
    const freshParsed = parseCsvRows(raw);
    csvImportState.rows = validateEmployeeImportRows(freshParsed, {
      domain,
      existingEmployees: employeesCache,
      pendingProfilesByEmail: csvImportState.pendingProfilesByEmail
    });
  }

  const queue = csvImportState.rows.filter(r => r.status === 'ready' || r.status === 'retry_profile');
  if (queue.length === 0) {
    renderCsvPreviewTable();
    setCsvMsg('Nothing to import — all valid rows have already been created or skipped.', true);
    return;
  }

  csvImportState.running = true;
  csvImportState.stopRequested = false;
  csvImportState._done = 0;
  csvImportState._total = queue.length;

  $('csv-preview-btn').disabled = true;
  $('csv-start-btn').classList.add('hidden');
  $('csv-stop-btn').classList.remove('hidden');
  $('csv-stop-btn').disabled = false;
  $('csv-download-failures-btn').classList.add('hidden');
  setCsvMsg('');

  let createdThisRun = 0;
  let skippedThisRun = 0;
  let failedThisRun = 0;

  for (let i = 0; i < queue.length; i++) {
    if (csvImportState.stopRequested) break;
    const item = queue[i];
    csvImportState._done = i;
    updateCsvProgressUi(i, queue.length, 'Importing employees...', `Processing row ${item.rowNumber}: ${item.name} (${item.email})`);

    let userId = item.userId || csvImportState.pendingProfilesByEmail[item.email]?.userId || null;
    let shouldSkip = false;
    let rowFailed = false;
    let failReason = '';

    // Step 1: Create auth user if not already created in a prior incomplete attempt
    if (!userId) {
      let attempt = 0;
      const maxRateRetries = 4;

      while (attempt <= maxRateRetries) {
        if (csvImportState.stopRequested) break;
        try {
          const { data, error } = await sbAdmin.auth.signUp({
            email: item.email,
            password
          });

          if (error) {
            if (isAlreadyRegisteredError(error)) {
              shouldSkip = true;
              item.status = 'skipped_registered';
              item.reason = 'User already registered in Auth';
              skippedThisRun++;
              break;
            }
            if (isRateLimitError(error) && attempt < maxRateRetries) {
              attempt++;
              const waitSec = 65 * attempt;
              const okToContinue = await waitWithCountdown(waitSec, `Rate limit hit on ${item.email} (attempt ${attempt}/${maxRateRetries}).`);
              if (!okToContinue) break;
              continue;
            }
            rowFailed = true;
            failReason = `Sign-up failed: ${error.message}`;
            break;
          }

          if (!data || !data.user) {
            rowFailed = true;
            failReason = 'Auth user not returned (check Confirm Email setting in Supabase Auth)';
            break;
          }

          userId = data.user.id;
          item.userId = userId;
          break;
        } catch (err) {
          if (isRateLimitError(err) && attempt < maxRateRetries) {
            attempt++;
            const okToContinue = await waitWithCountdown(65 * attempt, `Rate limit hit on ${item.email}.`);
            if (!okToContinue) break;
            continue;
          }
          rowFailed = true;
          failReason = `Network/sign-up error: ${err?.message || err}`;
          break;
        }
      }
    }

    if (csvImportState.stopRequested && !userId && !shouldSkip && !rowFailed) {
      break;
    }

    // Step 2: Insert profile row (without sending team notifications)
    if (!shouldSkip && !rowFailed && userId) {
      const { error: profErr } = await sbAdmin.from('profiles').insert({
        id: userId,
        full_name: item.name,
        email: item.email,
        role: 'employee',
        designation,
        mobile: item.mobile,
        village: item.village || null,
        block: item.block || null,
        card_theme: 'navy',
        card_bg: 'mesh'
      });

      if (profErr) {
        csvImportState.pendingProfilesByEmail[item.email] = { userId };
        item.status = 'profile_failed';
        item.reason = `Auth user created (${userId}), profile insert failed: ${profErr.message}`;
        failedThisRun++;
        rowFailed = true;
      } else {
        delete csvImportState.pendingProfilesByEmail[item.email];
        item.status = 'created';
        item.reason = 'Created';
        createdThisRun++;
      }
    } else if (rowFailed) {
      item.status = 'failed';
      item.reason = failReason;
      failedThisRun++;
    }

    csvImportState._done = i + 1;
    updateCsvProgressUi(i + 1, queue.length, csvImportState.stopRequested ? 'Stopping...' : 'Importing employees...', `Done ${i + 1} of ${queue.length} — Created: ${createdThisRun}, Skipped: ${skippedThisRun}, Failed: ${failedThisRun}`);

    // Pace requests between signUp calls (~1.4s) to reduce 429 likelihood
    if (i < queue.length - 1 && !csvImportState.stopRequested && !shouldSkip) {
      await sleepMs(1400);
    }
  }

  csvImportState.running = false;
  $('csv-preview-btn').disabled = false;
  $('csv-stop-btn').classList.add('hidden');

  if (typeof loadEmployees === 'function') {
    await loadEmployees();
  }

  const totalSkipped = csvImportState.rows.filter(r => r.status === 'skip_existing' || r.status === 'skipped_registered').length;
  const failureRows = csvImportState.rows.filter(r => r.status === 'invalid' || r.status === 'failed' || r.status === 'profile_failed');
  csvImportState.failures = failureRows;

  renderCsvPreviewTable();

  const summaryLabel = csvImportState.stopRequested ? 'Import stopped (safe to resume)' : 'Import complete';
  updateCsvProgressUi(
    csvImportState._done,
    queue.length,
    summaryLabel,
    `Run summary — Created: ${createdThisRun}, Skipped (this run / total): ${skippedThisRun} / ${totalSkipped}, Failed / Invalid: ${failureRows.length}`
  );

  if (failureRows.length > 0) {
    setCsvMsg(`${summaryLabel}: ${createdThisRun} created, ${totalSkipped} skipped, ${failureRows.length} failed/invalid. You can download the failure list or click Resume.`, true);
  } else if (csvImportState.stopRequested) {
    setCsvMsg(`Stopped safely after creating ${createdThisRun} account(s). Click Resume Import to continue.`, false, true);
  } else {
    setCsvMsg(`Done! ${createdThisRun} employee(s) created, ${totalSkipped} skipped.`, false, true);
  }
}

function downloadCsvFailureList() {
  const failureRows = csvImportState.failures || [];
  if (failureRows.length === 0) return;

  const headers = ['row', 'name', 'mobile', 'village', 'block', 'email', 'status', 'reason'];
  const rows = failureRows.map(r => [
    r.rowNumber,
    r.name,
    r.mobile || r.mobileRaw,
    r.village,
    r.block,
    r.email,
    r.status,
    r.reason
  ]);
  const csvStr = buildCsvContentWithBom(headers, rows);
  const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8;' });
  const dateTag = new Date().toISOString().slice(0, 10);
  saveOrShareFile(blob, `employee-import-failures-${dateTag}.csv`, 'text/csv;charset=utf-8');
}

function initCsvImportModal() {
  $('open-csv-import')?.addEventListener('click', openCsvImportModal);
  $('csv-close-btn')?.addEventListener('click', closeCsvImportModal);
  $('csv-footer-close-btn')?.addEventListener('click', closeCsvImportModal);
  $('csv-import-modal')?.addEventListener('click', (e) => {
    if (e.target === $('csv-import-modal')) closeCsvImportModal();
  });

  $('csv-file-input')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if ($('csv-paste-input')) {
        $('csv-paste-input').value = String(reader.result || '');
      }
      setCsvMsg(`Loaded file "${file.name}". Click Validate & Preview.`, false, true);
    };
    reader.onerror = () => {
      setCsvMsg('Could not read the selected CSV file.', true);
    };
    reader.readAsText(file, 'UTF-8');
  });

  $('csv-preview-btn')?.addEventListener('click', previewCsvImport);
  $('csv-start-btn')?.addEventListener('click', runCsvEmployeeImport);
  $('csv-stop-btn')?.addEventListener('click', () => {
    csvImportState.stopRequested = true;
    const stopBtn = $('csv-stop-btn');
    if (stopBtn) stopBtn.disabled = true;
    setCsvMsg('Stopping after current request...', false);
  });
  $('csv-download-failures-btn')?.addEventListener('click', downloadCsvFailureList);
}

if (typeof document !== 'undefined') {
  initCsvImportModal();
}

// =========================================================
// 4. SURVEYS / REPORT COLLECTION — STATE & DATE HELPERS
// =========================================================
let surveysCache = [];
let surveyRecipientsCache = [];
let surveyResponsesCache = [];
let currentSurveyDetailId = null;
let currentSurveyDetailTab = 'tracker';
let empSurveyTab = 'pending';

const surveyBuilderState = {
  questions: [],
  selectedIds: new Set(),
  searchQuery: '',
  saving: false
};

const surveyFillState = {
  surveyId: null,
  answers: {},
  uploadingQuestions: new Set(),
  submitting: false
};

function getTodayIstDateStr() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function toIstDateStr(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
}

function formatSurveyDateTimeIst(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
}

function formatSurveyShortIst(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
}

function formatSurveyDateShort(dateStr) {
  if (!dateStr) return 'No deadline';
  if (typeof formatDate === 'function') return formatDate(String(dateStr).slice(0, 10));
  return String(dateStr).slice(0, 10);
}

function isSurveyResponseLate(survey, response) {
  if (!survey || !survey.deadline || !response || !response.submitted_at) return false;
  const subDate = toIstDateStr(response.submitted_at);
  const deadDate = String(survey.deadline).slice(0, 10);
  return Boolean(subDate && deadDate && subDate > deadDate);
}

function renderSurveysPage() {
  const role = currentProfile?.role === 'boss' ? 'boss' : 'employee';
  if (role === 'boss') {
    if (currentSurveyDetailId) {
      renderBossSurveyDetail(currentSurveyDetailId);
    } else {
      renderBossSurveysList();
    }
  } else {
    renderEmpSurveysList();
  }
}

// =========================================================
// 5. BOSS: LOAD SURVEYS, LIST & DETAIL SHELL
// =========================================================
async function loadSurveysData() {
  if (!currentUser || currentProfile?.role !== 'boss') return;

  const [sRes, recRes, respRes] = await Promise.all([
    sb.from('surveys').select('*').order('created_at', { ascending: false }),
    sb.from('survey_recipients').select('*'),
    sb.from('survey_responses').select('*')
  ]);

  if (sRes.error) {
    console.error('Could not load surveys:', sRes.error.message);
    return;
  }
  surveysCache = sRes.data || [];
  surveyRecipientsCache = recRes.data || [];
  surveyResponsesCache = respRes.data || [];

  renderBossSurveysList();
  if (currentSurveyDetailId) {
    const stillExists = surveysCache.some(s => s.id === currentSurveyDetailId);
    if (stillExists) {
      renderBossSurveyDetail(currentSurveyDetailId);
    } else {
      closeBossSurveyDetail();
    }
  }
}

function renderBossSurveysList() {
  const listEl = $('boss-surveys-list');
  const countEl = $('boss-surveys-count');
  if (!listEl) return;

  if (countEl) countEl.textContent = String(surveysCache.length);

  if (currentSurveyDetailId) {
    listEl.classList.add('hidden');
    $('boss-survey-detail')?.classList.remove('hidden');
    return;
  }
  listEl.classList.remove('hidden');
  $('boss-survey-detail')?.classList.add('hidden');

  if (surveysCache.length === 0) {
    listEl.innerHTML = '<div class="empty-state">No surveys created yet. Click <strong>➕ Create Survey</strong> to collect reports from Panchayat Sahayaks.</div>';
    return;
  }

  const todayIst = getTodayIstDateStr();
  listEl.innerHTML = surveysCache.map(s => {
    const recs = surveyRecipientsCache.filter(r => r.survey_id === s.id);
    const recIds = new Set(recs.map(r => r.employee_id));
    const resps = surveyResponsesCache.filter(r => r.survey_id === s.id && recIds.has(r.employee_id));
    const total = recs.length;
    const submitted = resps.length;
    const pct = total > 0 ? Math.round((submitted / total) * 100) : 0;
    const isPastDeadline = Boolean(s.deadline && s.status === 'open' && String(s.deadline).slice(0, 10) < todayIst);
    const qCount = Array.isArray(s.questions) ? s.questions.length : 0;

    return `
      <div class="survey-card" data-survey-id="${s.id}">
        <div class="survey-card-head">
          <div class="survey-card-title-wrap">
            <h3 class="survey-card-title">${escapeHtml(s.title)}</h3>
            ${s.description ? `<p class="survey-card-desc">${escapeHtml(s.description)}</p>` : ''}
          </div>
          <span class="survey-status-pill ${s.status === 'closed' ? 'is-closed' : 'is-open'}">
            ${s.status === 'closed' ? 'Closed' : 'Open'}
          </span>
        </div>

        <div class="survey-card-meta">
          <span>📝 ${qCount} question${qCount === 1 ? '' : 's'}</span>
          <span class="${isPastDeadline ? 'survey-meta-late' : ''}">📅 ${s.deadline ? `Due ${escapeHtml(formatSurveyDateShort(s.deadline))}${isPastDeadline ? ' (Past due)' : ''}` : 'No deadline'}</span>
          <span>🕒 Created ${escapeHtml(formatSurveyDateShort(s.created_at))}</span>
        </div>

        <div class="survey-progress-row">
          <div class="survey-progress-bar">
            <div class="survey-progress-fill" style="width:${pct}%;"></div>
          </div>
          <span class="survey-progress-text"><strong>${submitted}</strong> / ${total} submitted (${pct}%)</span>
        </div>

        <div class="survey-card-actions">
          <button type="button" class="btn-primary btn-sm" data-survey-open="${s.id}">📊 Open &amp; Track</button>
          <button type="button" class="btn-secondary btn-sm" data-survey-dup="${s.id}">📋 Duplicate</button>
          <button type="button" class="btn-secondary btn-sm" data-survey-toggle="${s.id}">${s.status === 'closed' ? '🔓 Reopen' : '🔒 Close'}</button>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-survey-open]').forEach(btn => {
    btn.addEventListener('click', () => openBossSurveyDetail(btn.dataset.surveyOpen));
  });
  listEl.querySelectorAll('[data-survey-dup]').forEach(btn => {
    btn.addEventListener('click', () => {
      const s = surveysCache.find(x => x.id === btn.dataset.surveyDup);
      if (s) openSurveyBuilderModal(s);
    });
  });
  listEl.querySelectorAll('[data-survey-toggle]').forEach(btn => {
    btn.addEventListener('click', () => toggleSurveyStatus(btn.dataset.surveyToggle));
  });
}

function openBossSurveyDetail(surveyId, tab = 'tracker') {
  currentSurveyDetailId = surveyId;
  currentSurveyDetailTab = tab;
  renderBossSurveyDetail(surveyId);
}

function closeBossSurveyDetail() {
  currentSurveyDetailId = null;
  renderBossSurveysList();
}

function renderBossSurveyDetail(surveyId) {
  const s = surveysCache.find(x => x.id === surveyId);
  if (!s) {
    closeBossSurveyDetail();
    return;
  }

  $('boss-surveys-list')?.classList.add('hidden');
  const detailEl = $('boss-survey-detail');
  if (!detailEl) return;
  detailEl.classList.remove('hidden');

  if ($('survey-detail-title')) $('survey-detail-title').textContent = s.title;
  if ($('survey-detail-desc')) {
    $('survey-detail-desc').textContent = s.description || '';
    $('survey-detail-desc').classList.toggle('hidden', !s.description);
  }

  const pill = $('survey-detail-status-pill');
  if (pill) {
    pill.textContent = s.status === 'closed' ? 'Closed' : 'Open';
    pill.className = 'survey-status-pill ' + (s.status === 'closed' ? 'is-closed' : 'is-open');
  }

  const toggleBtn = $('survey-detail-toggle-status-btn');
  if (toggleBtn) {
    toggleBtn.textContent = s.status === 'closed' ? '🔓 Reopen Survey' : '🔒 Close Survey';
  }

  const recs = surveyRecipientsCache.filter(r => r.survey_id === s.id);
  const recIds = new Set(recs.map(r => r.employee_id));
  const resps = surveyResponsesCache.filter(r => r.survey_id === s.id && recIds.has(r.employee_id));
  const qCount = Array.isArray(s.questions) ? s.questions.length : 0;

  if ($('survey-detail-meta')) {
    $('survey-detail-meta').innerHTML = `
      <span>📅 Deadline: <strong>${escapeHtml(formatSurveyDateShort(s.deadline))}</strong></span>
      <span>👥 Recipients: <strong>${recs.length}</strong></span>
      <span>✅ Submitted: <strong>${resps.length} / ${recs.length}</strong></span>
      <span>📝 Questions: <strong>${qCount}</strong></span>
    `;
  }

  document.querySelectorAll('.survey-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.surveyTab === currentSurveyDetailTab);
  });

  const trackerPane = $('survey-tab-tracker');
  const resultsPane = $('survey-tab-results');
  if (trackerPane) trackerPane.classList.toggle('hidden', currentSurveyDetailTab !== 'tracker');
  if (resultsPane) resultsPane.classList.toggle('hidden', currentSurveyDetailTab !== 'results');

  if (currentSurveyDetailTab === 'tracker') {
    if (typeof renderBossSurveyTracker === 'function') {
      renderBossSurveyTracker(s, recs, resps);
    } else if (trackerPane) {
      trackerPane.innerHTML = `<div class="panel" style="padding:16px;"><p class="tool-note">Tracker view (${resps.length} / ${recs.length} submitted) will load here.</p></div>`;
    }
  } else {
    if (typeof renderBossSurveyResults === 'function') {
      renderBossSurveyResults(s, recs, resps);
    } else if (resultsPane) {
      resultsPane.innerHTML = `<div class="panel" style="padding:16px;"><p class="tool-note">Results &amp; export view (${resps.length} responses) will load here.</p></div>`;
    }
  }
}

async function toggleSurveyStatus(surveyId) {
  const s = surveysCache.find(x => x.id === surveyId);
  if (!s) return;
  const nextStatus = s.status === 'closed' ? 'open' : 'closed';
  const { error } = await sb.from('surveys').update({ status: nextStatus }).eq('id', surveyId);
  if (error) {
    alert('Could not update survey status: ' + error.message);
    return;
  }
  await loadSurveysData();
}

// =========================================================
// 6. BOSS: SURVEY BUILDER MODAL
// =========================================================
function setSbMsg(text, isErr = false, isOk = false) {
  const el = $('sb-msg');
  if (!el) return;
  el.textContent = text || '';
  el.className = 'msg' + (isErr ? ' err' : (isOk ? ' ok' : ''));
}

function makeBlankQuestion(index) {
  return {
    id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${index}`,
    label: '',
    type: 'short_text',
    options: [],
    required: true
  };
}

function openSurveyBuilderModal(duplicateFrom = null) {
  const modal = $('survey-builder-modal');
  if (!modal) return;

  setSbMsg('');
  $('sb-confirm-bar')?.classList.add('hidden');
  surveyBuilderState.saving = false;
  surveyBuilderState.searchQuery = '';
  if ($('sb-rec-search')) $('sb-rec-search').value = '';

  if (duplicateFrom) {
    if ($('sb-modal-title')) $('sb-modal-title').textContent = '📋 Duplicate Survey';
    if ($('sb-title')) $('sb-title').value = `${duplicateFrom.title} (Copy)`;
    if ($('sb-description')) $('sb-description').value = duplicateFrom.description || '';
    if ($('sb-deadline')) $('sb-deadline').value = '';
    const srcQs = Array.isArray(duplicateFrom.questions) ? duplicateFrom.questions : [];
    surveyBuilderState.questions = srcQs.length > 0
      ? srcQs.map((q, idx) => ({
          id: q.id || `q_${Date.now()}_${idx}`,
          label: q.label || '',
          type: q.type || 'short_text',
          options: Array.isArray(q.options) ? [...q.options] : [],
          required: q.required !== false
        }))
      : [makeBlankQuestion(0)];

    const oldRecs = surveyRecipientsCache
      .filter(r => r.survey_id === duplicateFrom.id)
      .map(r => r.employee_id);
    surveyBuilderState.selectedIds = new Set(
      oldRecs.length > 0 ? oldRecs : employeesCache.map(e => e.id)
    );
  } else {
    if ($('sb-modal-title')) $('sb-modal-title').textContent = '📊 Create Survey';
    if ($('sb-title')) $('sb-title').value = '';
    if ($('sb-description')) $('sb-description').value = '';
    if ($('sb-deadline')) $('sb-deadline').value = '';
    surveyBuilderState.questions = [makeBlankQuestion(0)];
    surveyBuilderState.selectedIds = new Set(employeesCache.map(e => e.id));
  }

  renderBuilderQuestions();
  renderBuilderBlockChips();
  renderBuilderRecipients();
  modal.classList.remove('hidden');
}

function closeSurveyBuilderModal() {
  $('sb-confirm-bar')?.classList.add('hidden');
  $('survey-builder-modal')?.classList.add('hidden');
}

function renderBuilderQuestions() {
  const listEl = $('sb-questions-list');
  const countEl = $('sb-q-count');
  if (!listEl) return;

  const qs = surveyBuilderState.questions;
  if (countEl) countEl.textContent = String(qs.length);

  listEl.innerHTML = qs.map((q, idx) => `
    <div class="sb-q-card" data-q-idx="${idx}">
      <div class="sb-q-card-top">
        <span class="sb-q-num">Q${idx + 1}</span>
        <div class="sb-q-order-btns">
          <button type="button" class="btn-secondary btn-xs" data-q-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move up">↑</button>
          <button type="button" class="btn-secondary btn-xs" data-q-down="${idx}" ${idx === qs.length - 1 ? 'disabled' : ''} title="Move down">↓</button>
          <button type="button" class="btn-secondary btn-xs survey-btn-danger" data-q-del="${idx}" ${qs.length <= 1 ? 'disabled' : ''} title="Remove question">✕</button>
        </div>
      </div>

      <div class="row2">
        <div class="field" style="margin-bottom:8px;">
          <label>Question Label <span class="req">*</span></label>
          <input type="text" data-q-label="${idx}" value="${escapeHtml(q.label)}" placeholder="e.g. Total functional toilets">
        </div>
        <div class="field" style="margin-bottom:8px;">
          <label>Answer Type</label>
          <select data-q-type="${idx}">
            <option value="short_text" ${q.type === 'short_text' ? 'selected' : ''}>Short Text</option>
            <option value="long_text" ${q.type === 'long_text' ? 'selected' : ''}>Long Text</option>
            <option value="number" ${q.type === 'number' ? 'selected' : ''}>Number</option>
            <option value="yes_no" ${q.type === 'yes_no' ? 'selected' : ''}>Yes / No</option>
            <option value="dropdown" ${q.type === 'dropdown' ? 'selected' : ''}>Dropdown</option>
            <option value="photo" ${q.type === 'photo' ? 'selected' : ''}>Photo Upload</option>
          </select>
        </div>
      </div>

      <div class="field ${q.type === 'dropdown' ? '' : 'hidden'}" style="margin-bottom:8px;" data-q-opts-wrap="${idx}">
        <label>Dropdown Options (comma-separated) <span class="req">*</span></label>
        <input type="text" data-q-opts="${idx}" value="${escapeHtml((q.options || []).join(', '))}" placeholder="e.g. Good, Needs Repair, Non-functional">
      </div>

      <label class="sb-q-req-toggle">
        <input type="checkbox" data-q-req="${idx}" ${q.required ? 'checked' : ''}>
        <span>Required question</span>
      </label>
    </div>
  `).join('');

  listEl.querySelectorAll('[data-q-label]').forEach(inp => {
    inp.addEventListener('input', () => {
      const idx = Number(inp.dataset.qLabel);
      if (surveyBuilderState.questions[idx]) surveyBuilderState.questions[idx].label = inp.value;
    });
  });

  listEl.querySelectorAll('[data-q-type]').forEach(sel => {
    sel.addEventListener('change', () => {
      const idx = Number(sel.dataset.qType);
      const q = surveyBuilderState.questions[idx];
      if (!q) return;
      q.type = sel.value;
      const optsWrap = listEl.querySelector(`[data-q-opts-wrap="${idx}"]`);
      if (optsWrap) optsWrap.classList.toggle('hidden', q.type !== 'dropdown');
    });
  });

  listEl.querySelectorAll('[data-q-opts]').forEach(inp => {
    inp.addEventListener('input', () => {
      const idx = Number(inp.dataset.qOpts);
      if (surveyBuilderState.questions[idx]) {
        surveyBuilderState.questions[idx].options = inp.value
          .split(',')
          .map(s => s.trim())
          .filter(Boolean);
      }
    });
  });

  listEl.querySelectorAll('[data-q-req]').forEach(chk => {
    chk.addEventListener('change', () => {
      const idx = Number(chk.dataset.qReq);
      if (surveyBuilderState.questions[idx]) surveyBuilderState.questions[idx].required = chk.checked;
    });
  });

  listEl.querySelectorAll('[data-q-up]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.qUp);
      if (idx > 0) {
        const arr = surveyBuilderState.questions;
        [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
        renderBuilderQuestions();
      }
    });
  });

  listEl.querySelectorAll('[data-q-down]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.qDown);
      const arr = surveyBuilderState.questions;
      if (idx < arr.length - 1) {
        [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
        renderBuilderQuestions();
      }
    });
  });

  listEl.querySelectorAll('[data-q-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.qDel);
      if (surveyBuilderState.questions.length > 1) {
        surveyBuilderState.questions.splice(idx, 1);
        renderBuilderQuestions();
      }
    });
  });
}

function renderBuilderBlockChips() {
  const wrap = $('sb-block-chips');
  if (!wrap) return;
  const blocksMap = new Map();
  employeesCache.forEach(emp => {
    const b = (emp.block || '').trim() || '(No Block)';
    if (!blocksMap.has(b)) blocksMap.set(b, []);
    blocksMap.get(b).push(emp.id);
  });

  const blocks = Array.from(blocksMap.keys()).sort((a, b) => a.localeCompare(b));
  if (blocks.length === 0) {
    wrap.innerHTML = '';
    return;
  }

  wrap.innerHTML = blocks.map(b => {
    const ids = blocksMap.get(b);
    const allSelected = ids.every(id => surveyBuilderState.selectedIds.has(id));
    return `
      <button type="button" class="sb-block-chip ${allSelected ? 'is-active' : ''}" data-block-chip="${escapeHtml(b)}">
        ${escapeHtml(b)} (${ids.length})
      </button>
    `;
  }).join('');

  wrap.querySelectorAll('[data-block-chip]').forEach(btn => {
    btn.addEventListener('click', () => {
      const blockName = btn.dataset.blockChip;
      const ids = blocksMap.get(blockName) || [];
      const allSelected = ids.every(id => surveyBuilderState.selectedIds.has(id));
      ids.forEach(id => {
        if (allSelected) surveyBuilderState.selectedIds.delete(id);
        else surveyBuilderState.selectedIds.add(id);
      });
      $('sb-confirm-bar')?.classList.add('hidden');
      renderBuilderBlockChips();
      renderBuilderRecipients();
    });
  });
}

function renderBuilderRecipients() {
  const listEl = $('sb-recipients-list');
  const countEl = $('sb-rec-count');
  if (!listEl) return;

  if (countEl) {
    countEl.textContent = `${surveyBuilderState.selectedIds.size} of ${employeesCache.length} selected`;
  }

  if (employeesCache.length === 0) {
    listEl.innerHTML = '<div class="empty-state" style="padding:12px;">No employees found. Add or import employees first.</div>';
    return;
  }

  const q = (surveyBuilderState.searchQuery || '').trim().toLowerCase();
  const filtered = (q
    ? employeesCache.filter(e =>
        (e.full_name || '').toLowerCase().includes(q) ||
        (e.village || '').toLowerCase().includes(q) ||
        (e.block || '').toLowerCase().includes(q)
      )
    : [...employeesCache]
  ).sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '', undefined, { sensitivity: 'base' }));

  if (filtered.length === 0) {
    listEl.innerHTML = '<div class="empty-state" style="padding:12px;">No employees match your search.</div>';
    return;
  }

  listEl.innerHTML = filtered.map(emp => {
    const checked = surveyBuilderState.selectedIds.has(emp.id);
    const loc = [emp.village, emp.block].filter(Boolean).join(', ');
    return `
      <label class="sb-rec-row">
        <input type="checkbox" data-rec-emp="${emp.id}" ${checked ? 'checked' : ''}>
        <span class="sb-rec-name">${escapeHtml(emp.full_name)}</span>
        ${loc ? `<span class="sb-rec-loc">${escapeHtml(loc)}</span>` : ''}
      </label>
    `;
  }).join('');

  listEl.querySelectorAll('[data-rec-emp]').forEach(chk => {
    chk.addEventListener('change', () => {
      const id = chk.dataset.recEmp;
      if (chk.checked) surveyBuilderState.selectedIds.add(id);
      else surveyBuilderState.selectedIds.delete(id);
      if (countEl) countEl.textContent = `${surveyBuilderState.selectedIds.size} of ${employeesCache.length} selected`;
      $('sb-confirm-bar')?.classList.add('hidden');
      renderBuilderBlockChips();
    });
  });
}

function validateSurveyBuilderForm() {
  const title = ($('sb-title')?.value || '').trim();
  const description = ($('sb-description')?.value || '').trim() || null;
  const deadline = ($('sb-deadline')?.value || '').trim() || null;

  if (!title) {
    setSbMsg('Please enter a survey title.', true);
    return null;
  }

  const cleanQuestions = surveyBuilderState.questions.map((q, idx) => ({
    id: q.id || `q_${Date.now()}_${idx}`,
    label: String(q.label || '').trim(),
    type: q.type || 'short_text',
    options: q.type === 'dropdown' ? (q.options || []).map(o => String(o).trim()).filter(Boolean) : [],
    required: q.required !== false
  }));

  if (cleanQuestions.length === 0) {
    setSbMsg('Add at least one question.', true);
    return null;
  }
  for (let i = 0; i < cleanQuestions.length; i++) {
    const q = cleanQuestions[i];
    if (!q.label) {
      setSbMsg(`Question ${i + 1} is missing a label.`, true);
      return null;
    }
    if (q.type === 'dropdown' && q.options.length === 0) {
      setSbMsg(`Question ${i + 1} ("${q.label}") needs at least one dropdown option.`, true);
      return null;
    }
  }

  const recipientIds = Array.from(surveyBuilderState.selectedIds);
  if (recipientIds.length === 0) {
    setSbMsg('Select at least one recipient employee.', true);
    return null;
  }

  return { title, description, deadline, cleanQuestions, recipientIds };
}

function requestSendSurvey() {
  if (surveyBuilderState.saving) return;
  setSbMsg('');
  const validated = validateSurveyBuilderForm();
  if (!validated) {
    $('sb-confirm-bar')?.classList.add('hidden');
    return;
  }
  const n = validated.recipientIds.length;
  const bar = $('sb-confirm-bar');
  const txt = $('sb-confirm-text');
  if (!bar || !txt) {
    saveAndSendSurvey();
    return;
  }
  txt.textContent = `Send to ${n} ${n === 1 ? 'person' : 'people'}?`;
  bar.classList.remove('hidden');
  bar.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

async function saveAndSendSurvey() {
  if (surveyBuilderState.saving) return;
  setSbMsg('');
  $('sb-confirm-bar')?.classList.add('hidden');

  const validated = validateSurveyBuilderForm();
  if (!validated) return;
  const { title, description, deadline, cleanQuestions, recipientIds } = validated;

  surveyBuilderState.saving = true;
  const sendBtn = $('sb-send-btn');
  if (sendBtn) {
    sendBtn.disabled = true;
    sendBtn.textContent = 'Sending...';
  }

  try {
    const { data: created, error: sErr } = await sb
      .from('surveys')
      .insert({
        title,
        description,
        questions: cleanQuestions,
        deadline,
        status: 'open',
        created_by: currentUser.id
      })
      .select()
      .single();

    if (sErr || !created) {
      setSbMsg('Could not create survey: ' + (sErr?.message || 'Unknown error'), true);
      return;
    }

    const recRows = recipientIds.map(empId => ({
      survey_id: created.id,
      employee_id: empId
    }));
    const { error: recErr } = await sb.from('survey_recipients').insert(recRows);
    if (recErr) {
      setSbMsg('Survey saved, but adding recipients failed: ' + recErr.message, true);
      await loadSurveysData();
      return;
    }

    const notifMsg = deadline
      ? `Please submit by ${formatSurveyDateShort(deadline)}.`
      : 'Please fill and submit this report.';
    const notifRows = recipientIds.map(empId => ({
      user_id: empId,
      type: 'survey_assigned',
      title: `📊 New Survey: ${title}`,
      message: notifMsg,
      survey_id: created.id
    }));
    const { error: nErr } = await sb.from('notifications').insert(notifRows);
    if (nErr) {
      console.warn('Survey notifications insert error:', nErr.message);
    }

    await loadSurveysData();
    closeSurveyBuilderModal();
    openBossSurveyDetail(created.id, 'tracker');
  } finally {
    surveyBuilderState.saving = false;
    if (sendBtn) {
      sendBtn.disabled = false;
      sendBtn.textContent = '🚀 Send Survey';
    }
  }
}

// =========================================================
// 7. EMPLOYEE: MY SURVEYS LIST & FILL FORM MODAL
// =========================================================
async function loadMySurveys() {
  if (!currentUser || currentProfile?.role === 'boss') return;

  const [sRes, respRes] = await Promise.all([
    sb.from('surveys').select('*').order('created_at', { ascending: false }),
    sb.from('survey_responses').select('*').eq('employee_id', currentUser.id)
  ]);

  if (sRes.error) {
    console.error('Could not load my surveys:', sRes.error.message);
    return;
  }
  surveysCache = sRes.data || [];
  surveyResponsesCache = respRes.data || [];

  updateEmpSurveyBadges();
  renderEmpSurveysList();
}

function updateEmpSurveyBadges() {
  const respBySurvey = new Map(surveyResponsesCache.map(r => [r.survey_id, r]));
  const pendingCount = surveysCache.filter(s => s.status === 'open' && !respBySurvey.has(s.id)).length;

  const pageTag = $('emp-surveys-count');
  if (pageTag) pageTag.textContent = String(surveysCache.length);

  const snbBadge = $('snb-badge-surveys');
  if (snbBadge) {
    snbBadge.textContent = String(pendingCount);
    snbBadge.style.display = pendingCount > 0 ? '' : 'none';
  }
  const bnavBadge = $('bnav-badge-surveys');
  if (bnavBadge) {
    bnavBadge.textContent = String(pendingCount);
    bnavBadge.style.display = pendingCount > 0 ? 'flex' : 'none';
  }
}

function renderEmpSurveysList() {
  const listEl = $('emp-surveys-list');
  if (!listEl) return;

  const respBySurvey = new Map(surveyResponsesCache.map(r => [r.survey_id, r]));
  const pendingList = surveysCache.filter(s => s.status === 'open' && !respBySurvey.has(s.id));
  const submittedList = surveysCache.filter(s => respBySurvey.has(s.id) && s.status === 'open');
  const closedList = surveysCache.filter(s => s.status === 'closed');

  if ($('emp-survey-badge-pending')) $('emp-survey-badge-pending').textContent = String(pendingList.length);
  if ($('emp-survey-badge-submitted')) $('emp-survey-badge-submitted').textContent = String(submittedList.length);
  if ($('emp-survey-badge-closed')) $('emp-survey-badge-closed').textContent = String(closedList.length);

  document.querySelectorAll('[data-emp-survey-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.empSurveyTab === empSurveyTab);
  });

  const activeItems = empSurveyTab === 'pending'
    ? pendingList
    : (empSurveyTab === 'submitted' ? submittedList : closedList);

  if (activeItems.length === 0) {
    const emptyMsg = empSurveyTab === 'pending'
      ? '🎉 No pending surveys right now!'
      : (empSurveyTab === 'submitted' ? 'No submitted open surveys.' : 'No closed surveys.');
    listEl.innerHTML = `<div class="empty-state">${emptyMsg}</div>`;
    return;
  }

  const todayIst = getTodayIstDateStr();

  listEl.innerHTML = activeItems.map(s => {
    const resp = respBySurvey.get(s.id);
    const isClosed = s.status === 'closed';
    const isLate = isSurveyResponseLate(s, resp);
    const isOverdueOpen = Boolean(!resp && !isClosed && s.deadline && String(s.deadline).slice(0, 10) < todayIst);
    const qCount = Array.isArray(s.questions) ? s.questions.length : 0;

    let statusPill = '<span class="survey-status-pill is-pending">Pending</span>';
    if (isClosed && resp) {
      statusPill = `<span class="survey-status-pill is-closed">Closed · Submitted${isLate ? ' (Late)' : ''}</span>`;
    } else if (isClosed) {
      statusPill = '<span class="survey-status-pill is-closed">Closed · Missed</span>';
    } else if (resp && isLate) {
      statusPill = '<span class="survey-status-pill is-late">Submitted (Late)</span>';
    } else if (resp) {
      statusPill = '<span class="survey-status-pill is-open">Submitted</span>';
    } else if (isOverdueOpen) {
      statusPill = '<span class="survey-status-pill is-late">Pending (Past due)</span>';
    }

    const btnLabel = isClosed ? '👁️ View' : (resp ? '✏️ Edit Response' : '📝 Fill Survey');

    return `
      <div class="survey-card">
        <div class="survey-card-head">
          <div class="survey-card-title-wrap">
            <h3 class="survey-card-title">${escapeHtml(s.title)}</h3>
            ${s.description ? `<p class="survey-card-desc">${escapeHtml(s.description)}</p>` : ''}
          </div>
          ${statusPill}
        </div>
        <div class="survey-card-meta">
          <span>📝 ${qCount} question${qCount === 1 ? '' : 's'}</span>
          <span class="${isOverdueOpen ? 'survey-meta-late' : ''}">📅 ${s.deadline ? `Due ${escapeHtml(formatSurveyDateShort(s.deadline))}` : 'No deadline'}</span>
          ${resp ? `<span>✅ Submitted ${escapeHtml(formatSurveyDateTimeIst(resp.submitted_at))}</span>` : ''}
        </div>
        <div class="survey-card-actions">
          <button type="button" class="btn-primary btn-sm" data-emp-fill-survey="${s.id}">${btnLabel}</button>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-emp-fill-survey]').forEach(btn => {
    btn.addEventListener('click', () => openSurveyFillModal(btn.dataset.empFillSurvey));
  });
}

function setSfMsg(text, isErr = false, isOk = false) {
  const el = $('sf-msg');
  if (!el) return;
  el.textContent = text || '';
  el.className = 'msg' + (isErr ? ' err' : (isOk ? ' ok' : ''));
}

function openSurveyFillModal(surveyId) {
  const s = surveysCache.find(x => x.id === surveyId);
  if (!s) return;
  const modal = $('survey-fill-modal');
  if (!modal) return;

  const existing = surveyResponsesCache.find(r => r.survey_id === surveyId);
  const isClosed = s.status === 'closed';
  const isLate = isSurveyResponseLate(s, existing);

  surveyFillState.surveyId = surveyId;
  surveyFillState.answers = existing && existing.answers && typeof existing.answers === 'object'
    ? { ...existing.answers }
    : {};
  surveyFillState.uploadingQuestions.clear();
  surveyFillState.submitting = false;
  setSfMsg('');

  if ($('sf-title')) $('sf-title').textContent = s.title;
  if ($('sf-desc')) {
    $('sf-desc').textContent = s.description || '';
    $('sf-desc').classList.toggle('hidden', !s.description);
  }
  if ($('sf-meta')) {
    const todayIst = getTodayIstDateStr();
    const pastDue = Boolean(!isClosed && s.deadline && String(s.deadline).slice(0, 10) < todayIst);
    $('sf-meta').innerHTML = `
      <span>📅 Deadline: <strong>${escapeHtml(formatSurveyDateShort(s.deadline))}</strong></span>
      ${isClosed ? '<span class="survey-status-pill is-closed">Closed (Read-only)</span>' : ''}
      ${!isClosed && pastDue && !existing ? '<span class="survey-status-pill is-late">Past deadline (will be marked Late)</span>' : ''}
      ${existing && isLate ? '<span class="survey-status-pill is-late">Submitted Late</span>' : ''}
    `;
  }

  if ($('sf-profile-banner') && currentProfile) {
    const loc = [
      currentProfile.village ? `Village: ${currentProfile.village}` : null,
      currentProfile.block ? `Block: ${currentProfile.block}` : null
    ].filter(Boolean).join(' • ');
    $('sf-profile-banner').innerHTML = `
      <strong>${escapeHtml(currentProfile.full_name || '')}</strong>
      ${loc ? `<span> · 📍 ${escapeHtml(loc)}</span>` : ''}
    `;
  }

  const submitBtn = $('sf-submit-btn');
  if (submitBtn) {
    submitBtn.classList.toggle('hidden', isClosed);
    submitBtn.disabled = false;
    submitBtn.textContent = existing ? '✅ Update Response' : '✅ Submit Report';
  }

  renderSurveyFillQuestions(s, isClosed);
  modal.classList.remove('hidden');
}

function closeSurveyFillModal() {
  $('survey-fill-modal')?.classList.add('hidden');
  surveyFillState.surveyId = null;
}

function renderSurveyFillQuestions(survey, readOnly) {
  const container = $('sf-questions-container');
  if (!container) return;

  const qs = Array.isArray(survey.questions) ? survey.questions : [];
  if (qs.length === 0) {
    container.innerHTML = '<p class="tool-note">No questions in this survey.</p>';
    return;
  }

  const disAttr = readOnly ? 'disabled' : '';

  container.innerHTML = qs.map((q, idx) => {
    const val = surveyFillState.answers[q.id] ?? '';
    const reqMark = q.required ? ' <span class="req">*</span>' : '';
    let inputHtml = '';

    if (q.type === 'number') {
      inputHtml = `<input type="number" step="any" data-sf-q="${escapeHtml(q.id)}" value="${escapeHtml(String(val))}" placeholder="Enter number" ${disAttr}>`;
    } else if (q.type === 'long_text') {
      inputHtml = `<textarea rows="3" data-sf-q="${escapeHtml(q.id)}" placeholder="Enter details..." ${disAttr}>${escapeHtml(String(val))}</textarea>`;
    } else if (q.type === 'dropdown') {
      const opts = Array.isArray(q.options) ? q.options : [];
      inputHtml = `
        <select data-sf-q="${escapeHtml(q.id)}" ${disAttr}>
          <option value="">— Select —</option>
          ${opts.map(o => `<option value="${escapeHtml(o)}" ${String(val) === String(o) ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('')}
        </select>
      `;
    } else if (q.type === 'yes_no') {
      inputHtml = `
        <div class="sf-yesno-group">
          <label class="sf-yesno-opt ${val === 'Yes' ? 'is-selected' : ''}">
            <input type="radio" name="sf_yn_${escapeHtml(q.id)}" value="Yes" data-sf-yn="${escapeHtml(q.id)}" ${val === 'Yes' ? 'checked' : ''} ${disAttr}>
            <span>Yes</span>
          </label>
          <label class="sf-yesno-opt ${val === 'No' ? 'is-selected' : ''}">
            <input type="radio" name="sf_yn_${escapeHtml(q.id)}" value="No" data-sf-yn="${escapeHtml(q.id)}" ${val === 'No' ? 'checked' : ''} ${disAttr}>
            <span>No</span>
          </label>
        </div>
      `;
    } else if (q.type === 'photo') {
      const photoUrl = typeof val === 'string' && val ? val : '';
      const isUploading = surveyFillState.uploadingQuestions.has(q.id);
      inputHtml = `
        <div class="sf-photo-box" data-sf-photo-wrap="${escapeHtml(q.id)}">
          ${photoUrl ? `
            <div class="sf-photo-preview-wrap">
              <img src="${escapeHtml(photoUrl)}" alt="Uploaded photo" class="sf-photo-thumb" data-sf-preview="${escapeHtml(q.id)}">
              ${readOnly ? '' : `<button type="button" class="btn-secondary btn-xs survey-btn-danger" data-sf-photo-clear="${escapeHtml(q.id)}">🗑️ Remove</button>`}
            </div>
          ` : ''}
          ${readOnly ? (photoUrl ? '' : '<span class="tool-note">No photo uploaded</span>') : `
            <div class="sf-photo-actions">
              <input type="file" accept="image/*" capture="environment" class="hidden" data-sf-file="${escapeHtml(q.id)}">
              <button type="button" class="btn-secondary btn-sm" data-sf-pick-photo="${escapeHtml(q.id)}" ${isUploading ? 'disabled' : ''}>
                ${isUploading ? '⏳ Compressing & uploading...' : (photoUrl ? '📷 Replace Photo' : '📷 Take / Choose Photo')}
              </button>
            </div>
          `}
        </div>
      `;
    } else {
      inputHtml = `<input type="text" data-sf-q="${escapeHtml(q.id)}" value="${escapeHtml(String(val))}" placeholder="Enter answer" ${disAttr}>`;
    }

    return `
      <div class="field sf-q-item">
        <label>${idx + 1}. ${escapeHtml(q.label)}${reqMark}</label>
        ${inputHtml}
      </div>
    `;
  }).join('');

  if (readOnly) {
    container.querySelectorAll('[data-sf-preview]').forEach(img => {
      img.addEventListener('click', () => openSurveyPhotoModal(img.src, 'Submitted Photo'));
    });
    return;
  }

  container.querySelectorAll('[data-sf-q]').forEach(el => {
    const evt = el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(evt, () => {
      surveyFillState.answers[el.dataset.sfQ] = el.value;
    });
  });

  container.querySelectorAll('[data-sf-yn]').forEach(radio => {
    radio.addEventListener('change', () => {
      const qId = radio.dataset.sfYn;
      surveyFillState.answers[qId] = radio.value;
      container.querySelectorAll(`[data-sf-yn="${CSS.escape(qId)}"]`).forEach(r => {
        r.closest('.sf-yesno-opt')?.classList.toggle('is-selected', r.checked);
      });
    });
  });

  container.querySelectorAll('[data-sf-pick-photo]').forEach(btn => {
    btn.addEventListener('click', () => {
      const qId = btn.dataset.sfPickPhoto;
      const fileInput = container.querySelector(`[data-sf-file="${CSS.escape(qId)}"]`);
      if (typeof openNativeFilePicker === 'function' && typeof isNativeApp === 'function' && isNativeApp()) {
        openNativeFilePicker(fileInput, (pickedFile) => {
          if (pickedFile) handleSurveyPhotoUpload(survey, qId, pickedFile);
        }, { acceptPdf: false });
      } else {
        fileInput?.click();
      }
    });
  });

  container.querySelectorAll('[data-sf-file]').forEach(inp => {
    inp.addEventListener('change', () => {
      const f = inp.files?.[0];
      if (f) handleSurveyPhotoUpload(survey, inp.dataset.sfFile, f);
    });
  });

  container.querySelectorAll('[data-sf-photo-clear]').forEach(btn => {
    btn.addEventListener('click', () => {
      delete surveyFillState.answers[btn.dataset.sfPhotoClear];
      renderSurveyFillQuestions(survey, false);
    });
  });

  container.querySelectorAll('[data-sf-preview]').forEach(img => {
    img.addEventListener('click', () => openSurveyPhotoModal(img.src, 'Photo Preview'));
  });
}

async function handleSurveyPhotoUpload(survey, qId, rawFile) {
  if (!rawFile || !currentUser) return;
  if (!rawFile.type || !rawFile.type.startsWith('image/')) {
    setSfMsg('Please choose an image file for photo questions.', true);
    return;
  }

  setSfMsg('');
  surveyFillState.uploadingQuestions.add(qId);
  renderSurveyFillQuestions(survey, false);

  try {
    const prefix = `surveys/${survey.id}/${currentUser.id}`;
    const url = await uploadFileToStorage(rawFile, prefix, { maxDimension: 800, quality: 0.5 });
    surveyFillState.answers[qId] = url;
  } catch (err) {
    setSfMsg('Photo upload failed: ' + (err?.message || err), true);
  } finally {
    surveyFillState.uploadingQuestions.delete(qId);
    renderSurveyFillQuestions(survey, false);
  }
}

async function submitSurveyResponse(e) {
  if (e) e.preventDefault();
  if (surveyFillState.submitting) return;
  const s = surveysCache.find(x => x.id === surveyFillState.surveyId);
  if (!s || s.status === 'closed') return;

  if (surveyFillState.uploadingQuestions.size > 0) {
    setSfMsg('Please wait for photo upload to finish.', true);
    return;
  }

  const qs = Array.isArray(s.questions) ? s.questions : [];
  const cleanAnswers = {};

  for (let i = 0; i < qs.length; i++) {
    const q = qs[i];
    const raw = surveyFillState.answers[q.id];
    const strVal = raw === null || raw === undefined ? '' : String(raw).trim();

    if (q.required && !strVal) {
      setSfMsg(`Please answer question ${i + 1}: "${q.label}"`, true);
      return;
    }
    if (q.type === 'number' && strVal !== '') {
      const num = Number(strVal);
      if (Number.isNaN(num)) {
        setSfMsg(`Question ${i + 1} ("${q.label}") must be a valid number.`, true);
        return;
      }
      cleanAnswers[q.id] = num;
    } else if (strVal !== '') {
      cleanAnswers[q.id] = strVal;
    }
  }

  surveyFillState.submitting = true;
  const submitBtn = $('sf-submit-btn');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting...';
  }

  try {
    const { error } = await sb
      .from('survey_responses')
      .upsert(
        {
          survey_id: s.id,
          employee_id: currentUser.id,
          answers: cleanAnswers,
          submitted_at: new Date().toISOString()
        },
        { onConflict: 'survey_id,employee_id' }
      );

    if (error) {
      setSfMsg('Could not submit survey: ' + error.message, true);
      return;
    }

    await loadMySurveys();
    closeSurveyFillModal();
  } finally {
    surveyFillState.submitting = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = '✅ Submit Report';
    }
  }
}

// =========================================================
// 8. BOSS: TRACKER, REMIND PENDING, DELETE + STORAGE CLEANUP (Step B)
// =========================================================
let trackerFilterStatus = 'all'; // 'all' | 'pending' | 'submitted'
let trackerSearchQuery = '';

function getSurveyEmpMap() {
  const map = new Map();
  (employeesCache || []).forEach(e => map.set(e.id, e));
  return map;
}

function renderBossSurveyTracker(survey, recs, resps) {
  const pane = $('survey-tab-tracker');
  if (!pane) return;

  const empMap = getSurveyEmpMap();
  const respByEmp = new Map(resps.map(r => [r.employee_id, r]));

  const rows = recs.map(rec => {
    const emp = empMap.get(rec.employee_id) || { id: rec.employee_id, full_name: 'Employee', village: '', block: '' };
    const resp = respByEmp.get(rec.employee_id) || null;
    const isSubmitted = Boolean(resp);
    const isLate = isSubmitted && isSurveyResponseLate(survey, resp);
    return { emp, resp, isSubmitted, isLate };
  });

  rows.sort((a, b) => {
    if (a.isSubmitted !== b.isSubmitted) return a.isSubmitted ? 1 : -1;
    return (a.emp.full_name || '').localeCompare(b.emp.full_name || '');
  });

  const total = rows.length;
  const submittedCount = rows.filter(r => r.isSubmitted).length;
  const pendingCount = total - submittedCount;
  const lateCount = rows.filter(r => r.isLate).length;
  const pct = total > 0 ? Math.round((submittedCount / total) * 100) : 0;

  const q = trackerSearchQuery.trim().toLowerCase();
  const filtered = rows.filter(r => {
    if (trackerFilterStatus === 'pending' && r.isSubmitted) return false;
    if (trackerFilterStatus === 'submitted' && !r.isSubmitted) return false;
    if (q) {
      const hay = `${r.emp.full_name || ''} ${r.emp.village || ''} ${r.emp.block || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  pane.innerHTML = `
    <div class="survey-tracker-summary">
      <div class="survey-progress-row">
        <div class="survey-progress-bar">
          <div class="survey-progress-fill" style="width:${pct}%;"></div>
        </div>
        <span class="survey-progress-text"><strong>${submittedCount}</strong> / ${total} submitted (${pct}%)${lateCount > 0 ? ` · <span class="survey-meta-late">${lateCount} late</span>` : ''}</span>
      </div>

      <div class="survey-tracker-toolbar">
        <div class="survey-filter-chips">
          <button type="button" class="sb-block-chip ${trackerFilterStatus === 'all' ? 'is-active' : ''}" data-tr-filter="all">Everyone (${total})</button>
          <button type="button" class="sb-block-chip ${trackerFilterStatus === 'pending' ? 'is-active' : ''}" data-tr-filter="pending">Pending (${pendingCount})</button>
          <button type="button" class="sb-block-chip ${trackerFilterStatus === 'submitted' ? 'is-active' : ''}" data-tr-filter="submitted">Submitted (${submittedCount})</button>
        </div>
        <div class="survey-tracker-right">
          <input type="text" id="tr-search-input" class="survey-search-input" value="${escapeHtml(trackerSearchQuery)}" placeholder="Filter name, village, block...">
          ${pendingCount > 0 && survey.status === 'open' ? `<button type="button" class="btn-primary btn-sm" id="tr-remind-pending-btn">🔔 Remind Pending (${pendingCount})</button>` : ''}
        </div>
      </div>
      <div class="msg" id="tr-msg"></div>
    </div>

    <div class="table-responsive survey-tracker-scroll" style="margin-top:10px;">
      <table class="storage-table survey-tracker-table">
        <thead>
          <tr>
            <th>Employee</th>
            <th>Village</th>
            <th>Block</th>
            <th>Status</th>
            <th>Submitted At</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.length === 0
            ? '<tr><td colspan="5" style="text-align:center;color:var(--slate);padding:20px;">No recipients match this filter.</td></tr>'
            : filtered.map(r => {
                let badge = '<span class="survey-status-pill is-pending">Pending</span>';
                if (r.isSubmitted && r.isLate) {
                  badge = '<span class="survey-status-pill is-late">Submitted (Late)</span>';
                } else if (r.isSubmitted) {
                  badge = '<span class="survey-status-pill is-open">Submitted</span>';
                }
                return `
                  <tr>
                    <td><strong>${escapeHtml(r.emp.full_name || 'Employee')}</strong></td>
                    <td>${escapeHtml(r.emp.village || '—')}</td>
                    <td>${escapeHtml(r.emp.block || '—')}</td>
                    <td>${badge}</td>
                    <td>${r.resp ? escapeHtml(formatSurveyDateTimeIst(r.resp.submitted_at)) : '—'}</td>
                  </tr>
                `;
              }).join('')}
        </tbody>
      </table>
    </div>

    <div class="survey-tracker-cards" style="margin-top:10px;">
      ${filtered.length === 0
        ? '<div class="empty-state" style="padding:18px;">No recipients match this filter.</div>'
        : filtered.map(r => {
            let badge = '<span class="survey-status-pill is-pending">Pending</span>';
            if (r.isSubmitted && r.isLate) {
              badge = '<span class="survey-status-pill is-late">Late</span>';
            } else if (r.isSubmitted) {
              badge = '<span class="survey-status-pill is-open">Submitted</span>';
            }
            const loc = [r.emp.village, r.emp.block].filter(Boolean).join(', ') || '—';
            const timeText = r.resp ? formatSurveyShortIst(r.resp.submitted_at) : '';
            return `
              <div class="survey-tracker-card">
                <div class="stc-top">
                  <strong class="stc-name">${escapeHtml(r.emp.full_name || 'Employee')}</strong>
                  ${badge}
                </div>
                <div class="stc-sub">
                  <span class="stc-loc">${escapeHtml(loc)}</span>
                  ${timeText ? `<span class="stc-time">${escapeHtml(timeText)}</span>` : ''}
                </div>
              </div>
            `;
          }).join('')}
    </div>
  `;

  pane.querySelectorAll('[data-tr-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      trackerFilterStatus = btn.dataset.trFilter || 'all';
      renderBossSurveyTracker(survey, recs, resps);
    });
  });

  pane.querySelector('#tr-search-input')?.addEventListener('input', (e) => {
    trackerSearchQuery = e.target.value || '';
    renderBossSurveyTracker(survey, recs, resps);
  });

  pane.querySelector('#tr-remind-pending-btn')?.addEventListener('click', async () => {
    const pendingEmpIds = rows.filter(r => !r.isSubmitted).map(r => r.emp.id);
    if (pendingEmpIds.length === 0) return;
    if (!confirm(`Send reminder notification to ${pendingEmpIds.length} pending employee(s)?`)) return;

    const btn = pane.querySelector('#tr-remind-pending-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Sending...';
    }

    const notifRows = pendingEmpIds.map(empId => ({
      user_id: empId,
      type: 'survey_reminder',
      title: `⏰ Survey Reminder: ${survey.title}`,
      message: survey.deadline
        ? `Pending report due ${formatSurveyDateShort(survey.deadline)}. Please submit soon.`
        : 'Your survey response is pending. Please submit soon.',
      survey_id: survey.id
    }));

    const { error } = await sb.from('notifications').insert(notifRows);
    const msgEl = pane.querySelector('#tr-msg');
    if (error) {
      if (msgEl) {
        msgEl.textContent = 'Could not send reminders: ' + error.message;
        msgEl.className = 'msg err';
      }
    } else {
      if (msgEl) {
        msgEl.textContent = `Sent reminder to ${pendingEmpIds.length} pending employee(s).`;
        msgEl.className = 'msg ok';
      }
    }
    if (btn) {
      btn.disabled = false;
      btn.textContent = `🔔 Remind Pending (${pendingEmpIds.length})`;
    }
  });
}

async function listAllSurveyStoragePaths(surveyId) {
  const collected = [];
  const rootPrefix = `surveys/${surveyId}`;
  try {
    const { data: topEntries, error } = await sb.storage.from('attachments').list(rootPrefix, { limit: 1000 });
    if (error || !topEntries) return collected;

    for (const entry of topEntries) {
      if (!entry.name) continue;
      if (entry.id === null) {
        // Subfolder (e.g. employee_id)
        const subPrefix = `${rootPrefix}/${entry.name}`;
        const { data: files } = await sb.storage.from('attachments').list(subPrefix, { limit: 1000 });
        if (files) {
          files.forEach(f => {
            if (f.name && f.id !== null) collected.push(`${subPrefix}/${f.name}`);
          });
        }
      } else {
        collected.push(`${rootPrefix}/${entry.name}`);
      }
    }
  } catch (err) {
    console.warn('Error listing survey storage folder:', err);
  }
  return collected;
}

async function deleteSurveyWithPhotos(surveyId) {
  const s = surveysCache.find(x => x.id === surveyId);
  if (!s) return;
  if (!confirm(`Permanently delete "${s.title}" and all submitted responses & photos? This cannot be undone.`)) {
    return;
  }

  const delBtn = $('survey-detail-delete-btn');
  if (delBtn) {
    delBtn.disabled = true;
    delBtn.textContent = 'Deleting...';
  }

  try {
    // 1. Collect all storage paths under surveys/<survey_id>/ plus any URLs in responses
    const pathSet = new Set(await listAllSurveyStoragePaths(surveyId));
    const resps = surveyResponsesCache.filter(r => r.survey_id === surveyId);
    const qs = Array.isArray(s.questions) ? s.questions : [];
    const photoQIds = qs.filter(q => q.type === 'photo').map(q => q.id);
    resps.forEach(r => {
      photoQIds.forEach(qId => {
        const url = r.answers?.[qId];
        if (url && typeof getStoragePathFromUrl === 'function') {
          const p = getStoragePathFromUrl(url);
          if (p) pathSet.add(p);
        }
      });
    });

    const allPaths = Array.from(pathSet);
    for (let i = 0; i < allPaths.length; i += 100) {
      const chunk = allPaths.slice(i, i + 100);
      const { error: remErr } = await sb.storage.from('attachments').remove(chunk);
      if (remErr) console.warn('Survey photo remove warning:', remErr.message);
    }

    // 2. Delete survey row (cascades recipients, responses, reminder logs)
    const { error: delErr } = await sb.from('surveys').delete().eq('id', surveyId);
    if (delErr) {
      alert('Could not delete survey: ' + delErr.message);
      return;
    }

    currentSurveyDetailId = null;
    await loadSurveysData();
    if (typeof loadBossStorageData === 'function') {
      await loadBossStorageData();
    }
  } finally {
    if (delBtn) {
      delBtn.disabled = false;
      delBtn.textContent = '🗑️ Delete';
    }
  }
}

async function loadBossSurveyStoragePhotos() {
  if (currentProfile?.role !== 'boss') return;
  const tbody = $('storage-survey-photos-tbody');
  const countTag = $('storage-survey-photos-count');
  if (!tbody) return;

  tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--slate);">Loading survey photos...</td></tr>';

  try {
    const [sRes, rRes] = await Promise.all([
      sb.from('surveys').select('id, title, questions'),
      sb.from('survey_responses').select('id, survey_id, employee_id, answers, submitted_at')
    ]);
    if (sRes.error || rRes.error) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--red);">Could not load survey photos.</td></tr>';
      return;
    }

    const surveyMap = new Map((sRes.data || []).map(s => [s.id, s]));
    const empMap = getSurveyEmpMap();
    const photoRows = [];

    (rRes.data || []).forEach(resp => {
      const survey = surveyMap.get(resp.survey_id);
      if (!survey || !resp.answers) return;
      const qs = Array.isArray(survey.questions) ? survey.questions : [];
      qs.forEach(q => {
        if (q.type !== 'photo') return;
        const url = resp.answers[q.id];
        if (!url || typeof url !== 'string') return;
        const path = typeof getStoragePathFromUrl === 'function' ? getStoragePathFromUrl(url) : '';
        photoRows.push({
          responseId: resp.id,
          surveyId: survey.id,
          surveyTitle: survey.title,
          questionId: q.id,
          questionLabel: q.label,
          empName: empMap.get(resp.employee_id)?.full_name || 'Employee',
          submittedAt: resp.submitted_at,
          url,
          path,
          answers: resp.answers
        });
      });
    });

    if (countTag) {
      countTag.textContent = `${photoRows.length} photo${photoRows.length === 1 ? '' : 's'}`;
    }

    if (photoRows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--slate);padding:20px;">No survey photos uploaded yet.</td></tr>';
      return;
    }

    tbody.innerHTML = photoRows.map((p, idx) => `
      <tr class="storage-row">
        <td data-label="Photo / Survey">
          <div style="display:flex;align-items:center;gap:10px;">
            <img src="${escapeHtml(p.url)}" alt="Survey photo" class="sr-thumb" data-sp-view="${idx}" style="width:42px;height:42px;">
            <div>
              <div style="font-weight:600;">${escapeHtml(p.surveyTitle)}</div>
              <div style="font-size:11.5px;color:var(--slate);">${escapeHtml(p.questionLabel)}</div>
            </div>
          </div>
        </td>
        <td data-label="Employee">${escapeHtml(p.empName)}</td>
        <td data-label="File Size"><span class="tag">Survey Photo</span></td>
        <td data-label="Uploaded">${escapeHtml(formatSurveyDateTimeIst(p.submittedAt))}</td>
        <td data-label="Actions">
          <button type="button" class="btn-text-small" data-sp-del="${idx}" style="color:var(--red);">Delete</button>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-sp-view]').forEach(img => {
      img.addEventListener('click', () => {
        const p = photoRows[Number(img.dataset.spView)];
        if (p) openSurveyPhotoModal(p.url, `${p.empName} — ${p.questionLabel}`);
      });
    });

    tbody.querySelectorAll('[data-sp-del]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const p = photoRows[Number(btn.dataset.spDel)];
        if (!p) return;
        if (!confirm(`Delete this photo from "${p.surveyTitle}" (${p.empName})?`)) return;
        btn.disabled = true;
        btn.textContent = 'Deleting...';
        try {
          if (p.path) {
            await sb.storage.from('attachments').remove([p.path]);
          }
          const updatedAnswers = { ...p.answers };
          delete updatedAnswers[p.questionId];
          await sb.from('survey_responses').update({ answers: updatedAnswers }).eq('id', p.responseId);
          await loadBossSurveyStoragePhotos();
          if (typeof loadSurveysData === 'function') await loadSurveysData();
        } catch (err) {
          alert('Could not delete survey photo: ' + (err?.message || err));
          btn.disabled = false;
          btn.textContent = 'Delete';
        }
      });
    });
  } catch (err) {
    console.error('loadBossSurveyStoragePhotos error:', err);
  }
}

// =========================================================
// 9. BOSS: RESULTS, AGGREGATION, CSV BOM & PDF EXPORT (Step C)
// =========================================================
function computeSurveyQuestionSummary(q, resps) {
  const vals = resps
    .map(r => r.answers?.[q.id])
    .filter(v => v !== undefined && v !== null && String(v).trim() !== '');

  if (q.type === 'number') {
    const nums = vals.map(Number).filter(n => !Number.isNaN(n));
    if (nums.length === 0) return 'Sum: 0';
    const sum = nums.reduce((a, b) => a + b, 0);
    const avg = sum / nums.length;
    const sumStr = Number.isInteger(sum) ? String(sum) : sum.toFixed(2);
    const avgStr = Number.isInteger(avg) ? String(avg) : avg.toFixed(1);
    return `Sum: ${sumStr} (Avg: ${avgStr})`;
  }
  if (q.type === 'yes_no') {
    const yes = vals.filter(v => v === 'Yes').length;
    const no = vals.filter(v => v === 'No').length;
    return `Yes: ${yes}, No: ${no}`;
  }
  if (q.type === 'dropdown') {
    const counts = new Map();
    vals.forEach(v => {
      const k = String(v);
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    if (counts.size === 0) return '0 answered';
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([k, c]) => `${k}: ${c}`)
      .join(', ');
  }
  if (q.type === 'photo') {
    return `${vals.length} photo${vals.length === 1 ? '' : 's'}`;
  }
  return `${vals.length} answered`;
}

function renderBossSurveyResults(survey, recs, resps) {
  const pane = $('survey-tab-results');
  if (!pane) return;

  const empMap = getSurveyEmpMap();
  const qs = Array.isArray(survey.questions) ? survey.questions : [];
  const sortedResps = [...resps].sort((a, b) => {
    const na = empMap.get(a.employee_id)?.full_name || '';
    const nb = empMap.get(b.employee_id)?.full_name || '';
    return na.localeCompare(nb);
  });

  const totalsByQ = qs.map(q => computeSurveyQuestionSummary(q, sortedResps));

  pane.innerHTML = `
    <div class="survey-results-toolbar">
      <div class="survey-results-info">
        <strong>${sortedResps.length}</strong> of ${recs.length} response(s) received
      </div>
      <div class="survey-results-exports">
        <button type="button" class="btn-secondary btn-sm" id="sr-export-csv-btn" ${sortedResps.length === 0 ? 'disabled' : ''}>📥 Export CSV</button>
        <button type="button" class="btn-primary btn-sm" id="sr-export-pdf-btn" ${sortedResps.length === 0 ? 'disabled' : ''}>📄 Export PDF</button>
      </div>
    </div>
    <div class="msg" id="sr-export-msg"></div>

    ${sortedResps.length === 0
      ? '<div class="empty-state" style="margin-top:12px;">No responses submitted yet.</div>'
      : `
        <div class="survey-scroll-hint">↔ Scroll sideways to view all columns</div>
        <div class="table-responsive survey-results-scroll" style="margin-top:6px;">
          <table class="storage-table survey-results-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Employee</th>
                <th>Village</th>
                <th>Block</th>
                <th>Submitted</th>
                <th>Status</th>
                ${qs.map(q => `<th>${escapeHtml(q.label)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${sortedResps.map((r, rIdx) => {
                const emp = empMap.get(r.employee_id) || { full_name: 'Employee', village: '', block: '' };
                const late = isSurveyResponseLate(survey, r);
                return `
                  <tr>
                    <td>${rIdx + 1}</td>
                    <td><strong>${escapeHtml(emp.full_name || 'Employee')}</strong></td>
                    <td>${escapeHtml(emp.village || '—')}</td>
                    <td>${escapeHtml(emp.block || '—')}</td>
                    <td>${escapeHtml(formatSurveyDateTimeIst(r.submitted_at))}</td>
                    <td>${late ? '<span class="survey-status-pill is-late">Late</span>' : '<span class="survey-status-pill is-open">On time</span>'}</td>
                    ${qs.map(q => {
                      const val = r.answers?.[q.id];
                      if (q.type === 'photo') {
                        if (!val) return '<td>—</td>';
                        return `<td><img src="${escapeHtml(String(val))}" alt="Photo" class="sr-thumb" data-sr-photo-url="${escapeHtml(String(val))}" data-sr-photo-cap="${escapeHtml((emp.full_name || 'Employee') + ' — ' + q.label)}"></td>`;
                      }
                      return `<td>${val !== undefined && val !== null && String(val) !== '' ? escapeHtml(String(val)) : '—'}</td>`;
                    }).join('')}
                  </tr>
                `;
              }).join('')}
            </tbody>
            <tfoot>
              <tr class="sr-totals-row">
                <td colspan="6"><strong>Summary / Totals (${sortedResps.length})</strong></td>
                ${totalsByQ.map(t => `<td><strong>${escapeHtml(t)}</strong></td>`).join('')}
              </tr>
            </tfoot>
          </table>
        </div>
      `}
  `;

  pane.querySelectorAll('[data-sr-photo-url]').forEach(img => {
    img.addEventListener('click', () => {
      openSurveyPhotoModal(img.dataset.srPhotoUrl, img.dataset.srPhotoCap || 'Photo');
    });
  });

  pane.querySelector('#sr-export-csv-btn')?.addEventListener('click', () => {
    exportSurveyResultsCsv(survey, sortedResps, totalsByQ);
  });

  pane.querySelector('#sr-export-pdf-btn')?.addEventListener('click', () => {
    exportSurveyResultsPdfOptionB(survey, sortedResps, totalsByQ);
  });
}

function makeSafeFilename(title) {
  return String(title || 'survey-report')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 60) || 'survey-report';
}

function exportSurveyResultsCsv(survey, sortedResps, totalsByQ) {
  const empMap = getSurveyEmpMap();
  const qs = Array.isArray(survey.questions) ? survey.questions : [];
  const headers = ['#', 'Employee', 'Village', 'Block', 'Submitted At (IST)', 'Status', ...qs.map(q => q.label)];

  const rows = sortedResps.map((r, idx) => {
    const emp = empMap.get(r.employee_id) || {};
    const late = isSurveyResponseLate(survey, r) ? 'Late' : 'On time';
    return [
      idx + 1,
      emp.full_name || 'Employee',
      emp.village || '',
      emp.block || '',
      formatSurveyDateTimeIst(r.submitted_at),
      late,
      ...qs.map(q => {
        const val = r.answers?.[q.id];
        return val === undefined || val === null ? '' : String(val);
      })
    ];
  });

  rows.push(['', '', '', '', '', '', ...qs.map(() => '')]);
  rows.push(['Summary', `${sortedResps.length} response(s)`, '', '', '', '', ...totalsByQ]);

  const csvStr = buildCsvContentWithBom(headers, rows);
  const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8;' });
  const dateTag = getTodayIstDateStr();
  saveOrShareFile(blob, `${makeSafeFilename(survey.title)}-${dateTag}.csv`, 'text/csv;charset=utf-8');
}

function wrapCanvasText(ctx, text, maxWidth) {
  const str = String(text ?? '');
  if (!str) return ['—'];
  const paragraphs = str.split(/\r?\n/);
  const lines = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (ctx.measureText(word).width <= maxWidth) {
          current = word;
        } else {
          // Break very long token (e.g. URL) by characters
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : ['—'];
}

function buildSurveyPdfPagesCanvases(survey, sortedResps, totalsByQ) {
  const empMap = getSurveyEmpMap();
  const qs = Array.isArray(survey.questions) ? survey.questions : [];

  // Landscape A4 @ ~150 DPI (1754 x 1240)
  const PAGE_W = 1754;
  const PAGE_H = 1240;
  const MARGIN_X = 48;
  const MARGIN_TOP = 44;
  const MARGIN_BOTTOM = 44;
  const USABLE_W = PAGE_W - MARGIN_X * 2;
  const FONT_FAMILY = "'Noto Sans Devanagari', 'Nirmala UI', 'Mangal', 'Kohinoor Devanagari', 'Segoe UI', Arial, sans-serif";

  const headers = ['#', 'Employee', 'Village', 'Block', 'Status', ...qs.map(q => q.label)];
  // Compute proportional column widths
  const baseWeights = [0.55, 1.5, 1.2, 1.1, 0.9, ...qs.map(q => (q.type === 'long_text' ? 1.8 : 1.15))];
  const weightSum = baseWeights.reduce((a, b) => a + b, 0);
  const colWidths = baseWeights.map(w => (w / weightSum) * USABLE_W);

  const dataRows = sortedResps.map((r, idx) => {
    const emp = empMap.get(r.employee_id) || {};
    const late = isSurveyResponseLate(survey, r) ? 'Late' : 'On time';
    return [
      String(idx + 1),
      emp.full_name || 'Employee',
      emp.village || '—',
      emp.block || '—',
      late,
      ...qs.map(q => {
        const v = r.answers?.[q.id];
        if (q.type === 'photo') return v ? '[Photo attached]' : '—';
        return v !== undefined && v !== null && String(v) !== '' ? String(v) : '—';
      })
    ];
  });

  const totalsRow = ['Summary', `${sortedResps.length} resp.`, '', '', '', ...totalsByQ];

  const pages = [];
  function createPage(isFirstPage) {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    let y = MARGIN_TOP;
    if (isFirstPage) {
      ctx.fillStyle = '#0F172A';
      ctx.font = `bold 28px ${FONT_FAMILY}`;
      const titleLines = wrapCanvasText(ctx, survey.title, USABLE_W);
      titleLines.forEach(line => {
        ctx.fillText(line, MARGIN_X, y + 24);
        y += 34;
      });

      ctx.fillStyle = '#475569';
      ctx.font = `17px ${FONT_FAMILY}`;
      const metaLine = `Deadline: ${formatSurveyDateShort(survey.deadline)}   |   Responses: ${sortedResps.length}   |   Generated: ${formatSurveyDateTimeIst(new Date().toISOString())}`;
      ctx.fillText(metaLine, MARGIN_X, y + 18);
      y += 32;

      if (survey.description) {
        const descLines = wrapCanvasText(ctx, survey.description, USABLE_W);
        descLines.forEach(line => {
          ctx.fillText(line, MARGIN_X, y + 16);
          y += 24;
        });
      }
      y += 12;
    }

    return { canvas, ctx, y };
  }

  function measureRow(ctx, cells, fontSpec, lineH) {
    ctx.font = fontSpec;
    const wrapped = cells.map((c, idx) => wrapCanvasText(ctx, c, Math.max(30, colWidths[idx] - 16)));
    const maxLines = Math.max(1, ...wrapped.map(lines => lines.length));
    return { wrapped, height: Math.max(34, maxLines * lineH + 14) };
  }

  function drawRow(ctx, y, wrapped, height, bgColor, textColor, fontSpec, lineH, borderColor = '#CBD5E1') {
    ctx.fillStyle = bgColor;
    ctx.fillRect(MARGIN_X, y, USABLE_W, height);

    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.strokeRect(MARGIN_X, y, USABLE_W, height);

    ctx.fillStyle = textColor;
    ctx.font = fontSpec;
    let x = MARGIN_X;
    wrapped.forEach((lines, idx) => {
      const w = colWidths[idx];
      if (idx > 0) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + height);
        ctx.stroke();
      }
      lines.forEach((line, lIdx) => {
        ctx.fillText(line, x + 8, y + 22 + lIdx * lineH);
      });
      x += w;
    });
  }

  const headerFont = `bold 16px ${FONT_FAMILY}`;
  const bodyFont = `15px ${FONT_FAMILY}`;
  const totalFont = `bold 15px ${FONT_FAMILY}`;
  const lineH = 21;

  let page = createPage(true);
  const headerMeasured = measureRow(page.ctx, headers, headerFont, lineH);
  drawRow(page.ctx, page.y, headerMeasured.wrapped, headerMeasured.height, '#0F172A', '#FFFFFF', headerFont, lineH, '#334155');
  page.y += headerMeasured.height;

  const maxY = PAGE_H - MARGIN_BOTTOM - 24;

  dataRows.forEach((row, rIdx) => {
    const measured = measureRow(page.ctx, row, bodyFont, lineH);
    if (page.y + measured.height > maxY) {
      pages.push(page.canvas);
      page = createPage(false);
      drawRow(page.ctx, page.y, headerMeasured.wrapped, headerMeasured.height, '#0F172A', '#FFFFFF', headerFont, lineH, '#334155');
      page.y += headerMeasured.height;
    }
    const bg = rIdx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
    drawRow(page.ctx, page.y, measured.wrapped, measured.height, bg, '#0F172A', bodyFont, lineH);
    page.y += measured.height;
  });

  const totalMeasured = measureRow(page.ctx, totalsRow, totalFont, lineH);
  if (page.y + totalMeasured.height > maxY) {
    pages.push(page.canvas);
    page = createPage(false);
    drawRow(page.ctx, page.y, headerMeasured.wrapped, headerMeasured.height, '#0F172A', '#FFFFFF', headerFont, lineH, '#334155');
    page.y += headerMeasured.height;
  }
  drawRow(page.ctx, page.y, totalMeasured.wrapped, totalMeasured.height, '#EEF2FF', '#1E1B4B', totalFont, lineH, '#A5B4FC');
  pages.push(page.canvas);

  // Add page numbers footer
  pages.forEach((cvs, idx) => {
    const c = cvs.getContext('2d');
    c.fillStyle = '#64748B';
    c.font = `14px ${FONT_FAMILY}`;
    c.fillText(`Page ${idx + 1} of ${pages.length}`, PAGE_W - MARGIN_X - 110, PAGE_H - 18);
  });

  return pages;
}

function exportSurveyResultsPdfOptionB(survey, sortedResps, totalsByQ) {
  const msgEl = $('sr-export-msg');
  if (!window.jspdf || !window.jspdf.jsPDF) {
    if (msgEl) {
      msgEl.textContent = 'PDF library (jsPDF) is not loaded.';
      msgEl.className = 'msg err';
    }
    return;
  }

  try {
    const canvases = buildSurveyPdfPagesCanvases(survey, sortedResps, totalsByQ);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

    canvases.forEach((canvas, idx) => {
      if (idx > 0) doc.addPage('a4', 'landscape');
      const imgData = canvas.toDataURL('image/jpeg', 0.78);
      doc.addImage(imgData, 'JPEG', 0, 0, 297, 210);
    });

    const blob = doc.output('blob');
    const dateTag = getTodayIstDateStr();
    saveOrShareFile(blob, `${makeSafeFilename(survey.title)}-${dateTag}.pdf`, 'application/pdf');
    if (msgEl) {
      msgEl.textContent = `PDF exported (${canvases.length} page${canvases.length === 1 ? '' : 's'}).`;
      msgEl.className = 'msg ok';
    }
  } catch (err) {
    console.error('PDF export error:', err);
    if (msgEl) {
      msgEl.textContent = 'Could not generate PDF: ' + (err?.message || err);
      msgEl.className = 'msg err';
    }
  }
}

// =========================================================
// 10. PHOTO LIGHTBOX, DEEP-LINKING & EVENT WIRING
// =========================================================
function openSurveyPhotoModal(url, caption = 'Photo') {
  const modal = $('survey-photo-modal');
  if (!modal || !url) return;
  if ($('sp-caption')) $('sp-caption').textContent = caption;
  if ($('sp-img')) $('sp-img').src = url;
  if ($('sp-open-link')) $('sp-open-link').href = url;
  modal.classList.remove('hidden');
}

function closeSurveyPhotoModal() {
  $('survey-photo-modal')?.classList.add('hidden');
  if ($('sp-img')) $('sp-img').src = '';
}

async function openSurveyFromNotification(surveyId) {
  if (!surveyId || !currentUser || !currentProfile) return;
  showPage('surveys');
  if (currentProfile.role === 'boss') {
    if (surveysCache.length === 0) await loadSurveysData();
    openBossSurveyDetail(surveyId, 'tracker');
  } else {
    if (surveysCache.length === 0) await loadMySurveys();
    openSurveyFillModal(surveyId);
  }
}

function initSurveyModule() {
  $('open-survey-builder-btn')?.addEventListener('click', () => openSurveyBuilderModal(null));
  $('sb-close-btn')?.addEventListener('click', closeSurveyBuilderModal);
  $('sb-cancel-btn')?.addEventListener('click', closeSurveyBuilderModal);
  $('survey-builder-modal')?.addEventListener('click', (e) => {
    if (e.target === $('survey-builder-modal')) closeSurveyBuilderModal();
  });

  $('sb-add-question-btn')?.addEventListener('click', () => {
    surveyBuilderState.questions.push(makeBlankQuestion(surveyBuilderState.questions.length));
    renderBuilderQuestions();
  });
  $('sb-rec-select-all')?.addEventListener('click', () => {
    surveyBuilderState.selectedIds = new Set(employeesCache.map(e => e.id));
    $('sb-confirm-bar')?.classList.add('hidden');
    renderBuilderBlockChips();
    renderBuilderRecipients();
  });
  $('sb-rec-clear')?.addEventListener('click', () => {
    surveyBuilderState.selectedIds.clear();
    $('sb-confirm-bar')?.classList.add('hidden');
    renderBuilderBlockChips();
    renderBuilderRecipients();
  });
  $('sb-rec-search')?.addEventListener('input', (e) => {
    surveyBuilderState.searchQuery = e.target.value || '';
    renderBuilderRecipients();
  });
  $('sb-send-btn')?.addEventListener('click', requestSendSurvey);
  $('sb-confirm-yes-btn')?.addEventListener('click', saveAndSendSurvey);
  $('sb-confirm-cancel-btn')?.addEventListener('click', () => {
    $('sb-confirm-bar')?.classList.add('hidden');
  });

  $('survey-detail-back-btn')?.addEventListener('click', closeBossSurveyDetail);
  $('survey-detail-toggle-status-btn')?.addEventListener('click', () => {
    if (currentSurveyDetailId) toggleSurveyStatus(currentSurveyDetailId);
  });
  $('survey-detail-duplicate-btn')?.addEventListener('click', () => {
    const s = surveysCache.find(x => x.id === currentSurveyDetailId);
    if (s) openSurveyBuilderModal(s);
  });
  $('survey-detail-delete-btn')?.addEventListener('click', () => {
    if (currentSurveyDetailId && typeof deleteSurveyWithPhotos === 'function') {
      deleteSurveyWithPhotos(currentSurveyDetailId);
    }
  });
  document.querySelectorAll('.survey-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      currentSurveyDetailTab = btn.dataset.surveyTab || 'tracker';
      if (currentSurveyDetailId) renderBossSurveyDetail(currentSurveyDetailId);
    });
  });

  document.querySelectorAll('[data-emp-survey-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      empSurveyTab = btn.dataset.empSurveyTab || 'pending';
      renderEmpSurveysList();
    });
  });

  $('sf-close-btn')?.addEventListener('click', closeSurveyFillModal);
  $('sf-cancel-btn')?.addEventListener('click', closeSurveyFillModal);
  $('survey-fill-modal')?.addEventListener('click', (e) => {
    if (e.target === $('survey-fill-modal')) closeSurveyFillModal();
  });
  $('sf-form')?.addEventListener('submit', submitSurveyResponse);

  $('sp-close-btn')?.addEventListener('click', closeSurveyPhotoModal);
  $('sp-done-btn')?.addEventListener('click', closeSurveyPhotoModal);
  $('survey-photo-modal')?.addEventListener('click', (e) => {
    if (e.target === $('survey-photo-modal')) closeSurveyPhotoModal();
  });

  // Handle Service Worker postMessage when user taps a Web Push notification while app is open
  if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg && msg.type === 'NOTIFICATION_NAVIGATE' && msg.url) {
        try {
          const u = new URL(msg.url);
          const hash = u.hash || '';
          if (hash.startsWith('#survey=')) {
            openSurveyFromNotification(hash.replace('#survey=', ''));
          } else if (hash.startsWith('#notice=') && typeof highlightAnnouncement === 'function') {
            highlightAnnouncement(hash.replace('#notice=', ''));
          } else if (hash.startsWith('#task=') && typeof openTaskDetail === 'function') {
            openTaskDetail(hash.replace('#task=', ''), { source: 'notification' });
          }
        } catch (e) {}
      }
    });
  }
}

if (typeof document !== 'undefined') {
  initCsvImportModal();
  initSurveyModule();
}

// Export pure functions for automated Node unit testing
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizeMobile10,
    isValidEmailAddress,
    escapeCsvCell,
    buildCsvContentWithBom,
    parseCsvRows,
    validateEmployeeImportRows,
    isRateLimitError,
    isAlreadyRegisteredError,
    toIstDateStr,
    isSurveyResponseLate,
    computeSurveyQuestionSummary
  };
}
