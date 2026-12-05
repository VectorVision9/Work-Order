// =========================================================
// E-OFFICE — app logic
// =========================================================
const { createClient } = supabase;

// Main client — used for whoever is actually logged in on this device
const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);

// Secondary client — used ONLY to create new employee accounts, so that
// creating an employee never logs the boss out of their own session.
const sbAdmin = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

let currentUser = null;
let currentProfile = null;
let allTasksCache = [];
let employeesCache = [];

// ---------- element shortcuts ----------
const $ = (id) => document.getElementById(id);

// ---------- capacitor / native helpers ----------
function isNativeApp() {
  return Boolean(window.Capacitor?.isNativePlatform && window.Capacitor.isNativePlatform());
}

function getCapacitorPlugin(name) {
  if (!window.Capacitor) return null;
  if (typeof window.Capacitor.registerPlugin === 'function') {
    return window.Capacitor.registerPlugin(name);
  }
  return window.Capacitor.Plugins ? window.Capacitor.Plugins[name] : null;
}

// ---------- ripple effect (modern button interaction, all dashboards) ----------
const RIPPLE_SELECTOR = '.btn-primary, .btn-secondary, .btn-secondary-small, .ic-remove, .topbar-right button';
document.addEventListener('click', (e) => {
  const btn = e.target.closest(RIPPLE_SELECTOR);
  if (!btn) return;

  const rect = btn.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height) * 2;
  const ripple = document.createElement('span');
  ripple.className = 'ripple-effect';
  ripple.style.width = ripple.style.height = `${size}px`;
  ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
  ripple.style.top = `${e.clientY - rect.top - size / 2}px`;

  btn.appendChild(ripple);
  ripple.addEventListener('animationend', () => ripple.remove());
});

// ---------- startup splash & native splash helpers ----------
let splashDismissed = false;
function dismissAppSplash() {
  if (splashDismissed) return;
  splashDismissed = true;
  const splash = $('app-splash');
  if (splash) {
    splash.classList.add('hidden');
    setTimeout(() => {
      splash.style.display = 'none';
    }, 300);
  }
}

function hideNativeSplash() {
  try {
    const SplashScreen = window.Capacitor?.Plugins?.SplashScreen || window.Capacitor?.registerPlugin?.('SplashScreen');
    if (SplashScreen && typeof SplashScreen.hide === 'function') {
      SplashScreen.hide();
    }
  } catch (err) {
    console.warn('Could not hide native splash:', err);
  }
}

// 8-second safety timeout so splash can never get stuck under any circumstance
setTimeout(() => {
  dismissAppSplash();
  hideNativeSplash();
}, 8000);

// ---------- native edge-to-edge safe area insets helper ----------
async function updateNativeSafeAreaInsets() {
  if (!isNativeApp()) return;
  const SystemUi = window.Capacitor?.Plugins?.SystemUi || getCapacitorPlugin('SystemUi');
  if (!SystemUi || typeof SystemUi.getSafeAreaInsets !== 'function') return;

  try {
    const insets = await SystemUi.getSafeAreaInsets();
    if (insets) {
      if (typeof insets.top === 'number') {
        document.documentElement.style.setProperty('--safe-top', insets.top + 'px');
      }
      if (typeof insets.bottom === 'number') {
        document.documentElement.style.setProperty('--safe-bottom', insets.bottom + 'px');
      }
      if (typeof insets.left === 'number') {
        document.documentElement.style.setProperty('--safe-left', insets.left + 'px');
      }
      if (typeof insets.right === 'number') {
        document.documentElement.style.setProperty('--safe-right', insets.right + 'px');
      }
    }
  } catch (e) {
    console.warn('Could not read safe-area insets:', e);
  }
}

if (isNativeApp()) {
  updateNativeSafeAreaInsets();
  window.addEventListener('resize', updateNativeSafeAreaInsets);
  window.addEventListener('orientationchange', updateNativeSafeAreaInsets);
  screen.orientation?.addEventListener('change', updateNativeSafeAreaInsets);
}

// ---------- cached profile & session helpers ----------
function getCachedProfile() {
  try {
    const raw = localStorage.getItem('eoffice-cached-profile');
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function setCachedProfile(profile) {
  try {
    if (profile) {
      localStorage.setItem('eoffice-cached-profile', JSON.stringify(profile));
    } else {
      localStorage.removeItem('eoffice-cached-profile');
    }
  } catch (e) {
    console.warn('Error saving cached profile:', e);
  }
}

function getStoredSession() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        const val = localStorage.getItem(key);
        if (val) {
          const parsed = JSON.parse(val);
          if (parsed && (parsed.access_token || parsed.user)) {
            return parsed;
          }
        }
      }
    }
  } catch (e) {
    console.warn('Error reading stored session:', e);
  }
  return null;
}

function renderDashboardPlaceholders(role) {
  if (role === 'boss') {
    const elList = $('employee-list');
    if (elList && !elList.children.length) {
      elList.innerHTML = `
        <div class="skeleton-block skeleton-card"></div>
        <div class="skeleton-block skeleton-card"></div>
        <div class="skeleton-block skeleton-card"></div>
      `;
    }
    const tsBoss = $('team-status-list-boss');
    if (tsBoss && !tsBoss.children.length) {
      tsBoss.innerHTML = `
        <div class="skeleton-block skeleton-row"></div>
        <div class="skeleton-block skeleton-row"></div>
        <div class="skeleton-block skeleton-row"></div>
      `;
    }
    const nList = $('notice-list');
    if (nList && !nList.children.length) {
      nList.innerHTML = `<div class="skeleton-block skeleton-card"></div>`;
    }
    const statTotal = $('stat-total');
    if (statTotal && !statTotal.textContent.trim()) statTotal.textContent = '...';
    const statPending = $('stat-pending');
    if (statPending && !statPending.textContent.trim()) statPending.textContent = '...';
    const statComplete = $('stat-complete');
    if (statComplete && !statComplete.textContent.trim()) statComplete.textContent = '...';
    const statOverdue = $('stat-overdue');
    if (statOverdue && !statOverdue.textContent.trim()) statOverdue.textContent = '...';
  } else {
    const myGrid = $('my-task-grid');
    if (myGrid && !myGrid.children.length) {
      myGrid.innerHTML = `
        <div class="skeleton-block skeleton-card"></div>
        <div class="skeleton-block skeleton-card"></div>
      `;
    }
    const tsEmp = $('team-status-list');
    if (tsEmp && !tsEmp.children.length) {
      tsEmp.innerHTML = `
        <div class="skeleton-block skeleton-row"></div>
        <div class="skeleton-block skeleton-row"></div>
        <div class="skeleton-block skeleton-row"></div>
      `;
    }
    const nListEmp = $('notice-list-emp');
    if (nListEmp && !nListEmp.children.length) {
      nListEmp.innerHTML = `<div class="skeleton-block skeleton-card"></div>`;
    }
    const esPending = $('es-pending');
    if (esPending && !esPending.textContent.trim()) esPending.textContent = '...';
    const esCompleted = $('es-completed');
    if (esCompleted && !esCompleted.textContent.trim()) esCompleted.textContent = '...';
    const esOverdue = $('es-overdue');
    if (esOverdue && !esOverdue.textContent.trim()) esOverdue.textContent = '...';
  }
}

// ---------- view switching ----------
function showAuth() {
  dismissAppSplash();
  hideNativeSplash();
  $('landing-view')?.classList.add('hidden');
  $('auth-view').classList.remove('hidden');
  $('app-view').classList.add('hidden');
  document.body.classList.remove('app-theme');
  stopPresenceHeartbeat();
  stopNotificationRealtime();
}

// ---------- theme (dark is the default look; light mode is the alternate) ----------
function getThemePref() {
  return localStorage.getItem('eoffice-theme') || 'dark';
}
function applyTheme(theme) {
  document.body.classList.toggle('app-theme', theme === 'dark');
  const btn = $('theme-toggle-btn');
  if (btn) btn.textContent = theme === 'dark' ? '☀️' : '🌙';
  const setBtn = $('settings-theme-toggle-btn');
  if (setBtn) setBtn.textContent = theme === 'dark' ? '☀️ Switch to Light Mode' : '🌙 Switch to Dark Mode';
  const setDesc = $('set-theme-desc');
  if (setDesc) setDesc.textContent = theme === 'dark' ? 'Current: Dark mode' : 'Current: Light mode';
}
function toggleTheme() {
  const next = getThemePref() === 'dark' ? 'light' : 'dark';
  localStorage.setItem('eoffice-theme', next);
  applyTheme(next);
  // Chart.js computes grid/text colors at draw time based on the theme,
  // so charts already on screen need a redraw or they'll stay stuck with
  // the old theme's colors until the next full page load.
  if ($('an-total') && typeof Chart !== 'undefined') renderAnalytics();
}
$('theme-toggle-btn').addEventListener('click', toggleTheme);

['holiday-view-all-btn', 'holiday-view-all-btn-boss'].forEach(id => {
  const btn = $(id);
  if (btn) btn.addEventListener('click', () => {
    showPage('calendar');
  });
});

// ---- fullscreen toggle (desktop / browser) ----
$('fullscreen-btn').addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
});
function showApp() {
  $('landing-view')?.classList.add('hidden');
  $('auth-view').classList.add('hidden');
  $('app-view').classList.remove('hidden');
}

// ---------- boot ----------
async function boot() {
  const stored = getStoredSession();

  if (stored) {
    // 1. Instant decision: user has stored credentials, go straight to dashboard
    const cachedProfile = getCachedProfile();
    const role = cachedProfile?.role || 'employee';

    // Mount dashboard UI with placeholders immediately — NO LOGIN FLASH!
    applyTheme(getThemePref());
    showApp();
    renderDashboardPlaceholders(role);

    if (cachedProfile) {
      currentProfile = cachedProfile;
      $('who-label').textContent = `Welcome back, ${cachedProfile.full_name}`;
      $('sidebar-user-avatar').textContent = getInitials(cachedProfile.full_name);
      $('sidebar-user-name').textContent = cachedProfile.full_name;
      $('sidebar-user-role').textContent = cachedProfile.role === 'boss' ? 'Boss' : (cachedProfile.designation || 'Employee');
      renderSidebarNav();
      if (role === 'boss') {
        $('boss-view').classList.remove('hidden');
        $('employee-view').classList.add('hidden');
      } else {
        $('employee-view').classList.remove('hidden');
        $('boss-view').classList.add('hidden');
      }
    }

    // Dismiss splash once first screen (dashboard with placeholders) is ready
    dismissAppSplash();
    hideNativeSplash();

    // 2. Background verification with sb.auth.getSession()
    try {
      const { data: { session }, error } = await sb.auth.getSession();
      if (session) {
        await onLoggedIn(session.user);
      } else if (error) {
        console.warn('Session verification error:', error);
        // Only log out if verification clearly fails on an online connection (not when offline)
        if (navigator.onLine && (error.status === 400 || error.status === 401 || error.message?.toLowerCase().includes('invalid') || error.message?.toLowerCase().includes('revoked'))) {
          setCachedProfile(null);
          await sb.auth.signOut();
        }
      } else {
        // Explicit null session from server (e.g. token expired/revoked)
        if (navigator.onLine) {
          setCachedProfile(null);
          await sb.auth.signOut();
        }
      }
    } catch (netErr) {
      console.warn('Network error during session verification, keeping cached session:', netErr);
    }
  } else {
    // No stored session: show landing page on web, or straight to login on Android / #login / deep-links
    const hash = window.location.hash || '';
    const isDeepLink = hash === '#login' || hash.startsWith('#survey=') || hash.startsWith('#task=') || hash.startsWith('#notice=');
    const nativePlatform = (typeof isNativeApp === 'function' && isNativeApp());
    if (!nativePlatform && !isDeepLink && typeof showLandingView === 'function') {
      showLandingView();
      dismissAppSplash();
      hideNativeSplash();
    } else {
      showAuth();
      dismissAppSplash();
      hideNativeSplash();
    }
  }
}

sb.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT') {
    clearSavedPageForUser(currentUser?.id || currentProfile?.id);
    currentUser = null;
    currentProfile = null;
    currentAppPage = 'dashboard';
    pageHistory = ['dashboard'];
    setCachedProfile(null);
    const nativePlatform = (typeof isNativeApp === 'function' && isNativeApp());
    if (!nativePlatform && typeof showLandingView === 'function') {
      try {
        if (window.location.hash === '#login') {
          history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      } catch (e) {}
      showLandingView();
    } else {
      showAuth();
    }
  }
});

async function onLoggedIn(user) {
  currentUser = user;
  const { data: profile, error } = await sb
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error || !profile) {
    setCachedProfile(null);
    $('login-error').textContent = 'Could not load your profile. Contact your admin.';
    await sb.auth.signOut();
    return;
  }

  currentProfile = profile;
  setCachedProfile(profile);
  dismissAppSplash();
  hideNativeSplash();
  $('who-label').textContent = `Welcome back, ${profile.full_name}`;
  showApp();
  applyTheme(getThemePref());
  renderDailyQuote();
  startPresenceHeartbeat();
  await loadNotifications();
  startNotificationRealtime();
  // Silently trigger 30-day notifications auto-cleanup in the background with timeout
  withTimeout(autoCleanupOldNotifications(), 4000).catch(() => {});
  // fire-and-forget: push setup must never be able to block the rest of
  // the app from loading, even if a browser/permission/network quirk
  // makes some part of it hang or fail
  initPushNotifications();

  $('sidebar-user-avatar').textContent = getInitials(profile.full_name);
  $('sidebar-user-name').textContent = profile.full_name;
  $('sidebar-user-role').textContent = profile.role === 'boss' ? 'Boss' : (profile.designation || 'Employee');
  renderSidebarNav();

  if (profile.role === 'boss') {
    $('boss-view').classList.remove('hidden');
    $('employee-view').classList.add('hidden');
    await loadBossData();
  } else {
    $('employee-view').classList.remove('hidden');
    $('boss-view').classList.add('hidden');
    await loadEmployeeData();
  }

  if (!hasDeepLinkOrPendingNotif() && currentAppPage && currentAppPage !== 'dashboard') {
    showPage(currentAppPage, false);
  }

  // Handle cold-start notification tap or URL hash navigation
  if (pendingNotificationSurveyId || pendingNotificationNoticeId || pendingNotificationTaskId) {
    const surveyTarget = pendingNotificationSurveyId;
    const noticeTarget = pendingNotificationNoticeId;
    const taskTarget = pendingNotificationTaskId;
    pendingNotificationSurveyId = null;
    pendingNotificationNoticeId = null;
    pendingNotificationTaskId = null;
    pendingNotificationType = null;
    setTimeout(() => {
      if (surveyTarget && typeof openSurveyFromNotification === 'function') {
        openSurveyFromNotification(surveyTarget);
      } else if (noticeTarget) {
        highlightAnnouncement(noticeTarget);
      } else if (taskTarget && taskTarget !== 'dashboard') {
        openTaskDetail(taskTarget, { source: 'notification' });
      } else {
        showPage('dashboard');
      }
    }, 200);
  } else {
    const hash = window.location.hash || '';
    if (hash === '#login') {
      try {
        history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch (e) {}
    } else if (hash.startsWith('#survey=')) {
      const sId = hash.replace('#survey=', '');
      if (sId && typeof openSurveyFromNotification === 'function') {
        setTimeout(() => openSurveyFromNotification(sId), 250);
      }
    } else if (hash.startsWith('#notice=')) {
      const nId = hash.replace('#notice=', '');
      if (nId) setTimeout(() => highlightAnnouncement(nId), 250);
    } else if (hash.startsWith('#task=')) {
      const tId = hash.replace('#task=', '');
      if (tId) setTimeout(() => openTaskDetail(tId, { source: 'notification' }), 250);
    }
  }
}

// ---------- login ----------
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('login-error').textContent = '';
  const rawLogin = $('login-email').value.trim();
  const domain = (typeof CONFIG !== 'undefined' && CONFIG.MOBILE_LOGIN_DOMAIN) ? CONFIG.MOBILE_LOGIN_DOMAIN.trim() : '';
  const email = (/^\d{10}$/.test(rawLogin) && domain) ? `${rawLogin}@${domain}` : rawLogin;
  const password = $('login-password').value;
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    $('login-error').textContent = error.message;
    return;
  }
  await onLoggedIn(data.user);
});

async function confirmLogout() {
  if (confirm('Are you sure you want to log out?')) {
    closeMobileDrawer();
    closeEmployeeDrawer();
    $('notif-panel')?.classList.add('hidden');
    const pwModal = $('change-pw-modal');
    if (pwModal) pwModal.classList.add('hidden');
    await cleanupPushOnLogout();
    await sb.auth.signOut();
  }
}

// ---------- logout handlers ----------
$('logout-btn').addEventListener('click', confirmLogout);
const sidebarLogoutBtn = $('sidebar-logout-btn');
if (sidebarLogoutBtn) sidebarLogoutBtn.addEventListener('click', confirmLogout);
const settingsLogoutBtn = $('settings-logout-btn');
if (settingsLogoutBtn) settingsLogoutBtn.addEventListener('click', confirmLogout);


// =========================================================
// BOSS DASHBOARD
// =========================================================
async function loadBossData() {
  await generateRecurringTasks();
  await Promise.all([loadEmployees(), loadTasks(), loadNotices(), loadRecurringTasks(), loadBossStorageData()]);
  if (typeof loadSurveysData === 'function') await loadSurveysData();
  renderEmployeeOfMonth();
  renderAnalytics();
  renderTeamStatus();
  renderHolidayWidget();
  loadRecentActivityFeed();
  if (currentAppPage === 'calendar') renderCalendarPage();
}

async function loadEmployees() {
  const { data, error } = await sb
    .from('profiles')
    .select('*')
    .eq('role', 'employee')
    .order('full_name');

  if (error) { console.error(error); return; }
  employeesCache = data || [];

  // employee ID card grid
  const list = $('employee-list');
  list.innerHTML = '';
  if (employeesCache.length === 0) {
    list.innerHTML = '<p style="color:#5B6472;font-style:italic;">No employees yet — add your first one below.</p>';
  } else {
    employeesCache.forEach(emp => {
      const theme = emp.card_theme || 'navy';
      const bg = emp.card_bg || 'mesh';
      const card = document.createElement('div');
      card.className = `id-card theme-${theme} bg-${bg}`;
      card.dataset.empId = emp.id;
      card.innerHTML = `
        <div class="ic-bg"></div>
        <div class="ic-glare"></div>
        <button class="ic-remove" data-remove-emp="${emp.id}" data-emp-name="${escapeHtml(emp.full_name)}">Remove</button>
        <div class="ic-content">
          <div class="ic-top">
            <div class="ic-avatar">${getInitials(emp.full_name)}</div>
          </div>
          <div class="ic-code">${employeeCode(emp)}</div>
          <div class="ic-name">${escapeHtml(emp.full_name)}</div>
          <div class="ic-details">
            ${emp.designation ? `<div class="ic-row ic-designation"><span class="ic-icon">💼</span>${escapeHtml(emp.designation)}</div>` : ''}
            ${(emp.village || emp.block) ? `<div class="ic-row"><span class="ic-icon">📍</span>${escapeHtml([emp.village, emp.block].filter(Boolean).join(', '))}</div>` : ''}
            <div class="ic-row"><span class="ic-icon">📧</span>${escapeHtml(emp.email || '—')}</div>
            <div class="ic-row"><span class="ic-icon">📱</span>${escapeHtml(emp.mobile || '—')}</div>
          </div>
          <div class="ic-footer"><span class="ic-status-dot ${getOnlineStatus(emp.last_seen_at).online ? '' : 'offline'}"></span>${escapeHtml(getOnlineStatus(emp.last_seen_at).label)}</div>
        </div>
      `;
      list.appendChild(card);
      attachCardTilt(card);
    });
  }
  $('employee-count-tag').textContent = employeesCache.length;

  list.querySelectorAll('.id-card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('button[data-remove-emp]')) return;
      const emp = employeesCache.find(x => x.id === card.dataset.empId);
      if (emp) openEmployeeDrawer(emp);
    });
  });

  list.querySelectorAll('button[data-remove-emp]').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const name = btn.dataset.empName;
      const confirmed = confirm(
        `Remove ${name}?\n\nThey will no longer appear in your employee list or be able to use the app. ` +
        `Any tasks currently assigned to them will show as "Unassigned" so you can hand them to someone else. ` +
        `Their past task history is kept.`
      );
      if (!confirmed) return;

      btn.disabled = true;
      btn.textContent = 'Removing...';
      const { error } = await sb
        .from('profiles')
        .delete()
        .eq('id', btn.dataset.removeEmp)
        .eq('role', 'employee');

      if (error) {
        alert('Could not remove employee: ' + error.message);
        btn.disabled = false;
        btn.textContent = 'Remove';
        return;
      }
      await loadEmployees();
      await loadTasks();
    });
  });

  // dropdowns
  const assignSelect = $('assign-employee');
  const filterSelect = $('filter-employee');
  assignSelect.innerHTML = '';
  filterSelect.innerHTML = '<option value="">All employees</option>';
  employeesCache.forEach(emp => {
    assignSelect.innerHTML += `<option value="${emp.id}">${escapeHtml(emp.full_name)}</option>`;
    filterSelect.innerHTML += `<option value="${emp.id}">${escapeHtml(emp.full_name)}</option>`;
  });
}

async function loadTasks() {
  const { data, error } = await sb
    .from('tasks')
    .select('*, employee:profiles!tasks_assigned_to_fkey(full_name)')
    .order('deadline', { ascending: true });

  if (error) { console.error(error); return; }
  allTasksCache = data || [];
  renderTasksTable();
}

function renderTasksTable() {
  const empFilter = $('filter-employee').value;
  const statusFilter = $('filter-status').value;
  const tbody = $('tasks-tbody');
  tbody.innerHTML = '';

  const rows = allTasksCache.filter(t => {
    if (empFilter && t.assigned_to !== empFilter) return false;
    if (statusFilter === 'overdue') return isOverdue(t);
    if (statusFilter && t.status !== statusFilter) return false;
    return true;
  });

  if (rows.length === 0) {
    tbody.innerHTML = '<tr class="empty-row"><td colspan="7">No tasks match this view yet.</td></tr>';
    return;
  }

  rows.forEach(t => {
    const meta = statusMeta(t);
    const tr = document.createElement('tr');
    tr.className = 'task-row';
    const isCompleted = t.status === 'complete' && t.completed_at;
    const completedText = isCompleted ? formatDateTime(t.completed_at) : '-';
    tr.innerHTML = `
      <td class="cell-employee" data-label="Employee">${escapeHtml(t.employee?.full_name || 'Unassigned')}</td>
      <td class="cell-task" data-label="Task"><strong>${escapeHtml(t.title)}</strong>${t.description ? `<div class="task-desc" style="color:#5B6472;font-size:12px;margin-top:4px;">${escapeHtml(t.description)}</div>` : ''}</td>
      <td class="cell-deadline" data-label="Deadline">${formatDate(t.deadline)}</td>
      <td class="cell-status" data-label="Status"><span class="badge ${meta.cls}">${meta.icon} ${meta.label}</span></td>
      <td class="cell-assigned" data-label="Assigned">${formatDate(t.created_at)}</td>
      <td class="cell-completed ${isCompleted ? '' : 'cell-empty'}" data-label="Completed">${completedText}</td>
      <td class="cell-actions" data-label="Actions">
        <button class="btn-text-small action-btn" data-history="${t.id}" data-title="${escapeHtml(t.title)}">View</button>
        <span class="action-sep">&nbsp;·&nbsp;</span>
        <button class="btn-text-small action-btn" data-comments="${t.id}" data-title="${escapeHtml(t.title)}">💬 Comments</button>
        <span class="action-sep">&nbsp;·&nbsp;</span>
        <button class="btn-danger-text action-btn" data-delete-task="${t.id}" data-task-title="${escapeHtml(t.title)}">Delete</button>
      </td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('button[data-history]').forEach(btn => {
    btn.addEventListener('click', () => openHistoryModal(btn.dataset.history, btn.dataset.title));
  });

  tbody.querySelectorAll('button[data-comments]').forEach(btn => {
    btn.addEventListener('click', () => openCommentsModal(btn.dataset.comments, btn.dataset.title));
  });

  tbody.querySelectorAll('button[data-delete-task]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ok = confirm(`Delete "${btn.dataset.taskTitle}"? This permanently removes the task and its history. This cannot be undone.`);
      if (!ok) return;
      btn.disabled = true;
      const { error } = await sb.from('tasks').delete().eq('id', btn.dataset.deleteTask);
      if (error) {
        alert('Could not delete task: ' + error.message);
        btn.disabled = false;
        return;
      }
      await loadTasks();
    });
  });
}

$('filter-employee').addEventListener('change', renderTasksTable);
$('filter-status').addEventListener('change', renderTasksTable);

// ---------- assign task ----------
$('assign-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('assign-msg');
  msg.textContent = '';
  msg.className = 'msg';

  const assigned_to = $('assign-employee').value;
  const deadline = $('assign-deadline').value;
  const title = $('assign-title').value.trim();
  const description = $('assign-desc').value.trim();
  const repeat = $('assign-repeat').value; // 'none' | 'daily' | 'weekly' | 'monthly'

  if (!assigned_to) {
    msg.textContent = 'Add an employee first.';
    msg.className = 'msg err';
    return;
  }

  const { data: inserted, error } = await sb.from('tasks').insert({
    title, description, deadline,
    assigned_to,
    created_by: currentUser.id,
    status: 'assigned'
  }).select().single();

  if (error) {
    msg.textContent = error.message;
    msg.className = 'msg err';
    return;
  }

  await sb.from('task_events').insert({
    task_id: inserted.id,
    event_type: 'assigned',
    from_employee: null,
    to_employee: assigned_to,
    actor: currentUser.id
  });

  await createNotification(assigned_to, 'task_assigned', 'New task assigned', `Boss assigned you a task: "${title}"`, inserted.id);

  // this first task already covers the deadline just picked — the
  // recurring template only needs to know when the NEXT one is due
  if (repeat !== 'none') {
    const anchor = parseDateStr(deadline);
    const next = nextOccurrence(repeat, anchor, [anchor.getDay()], anchor.getDate());
    const { error: recurError } = await sb.from('recurring_tasks').insert({
      title, description, assigned_to,
      frequency: repeat,
      days_of_week: repeat === 'weekly' ? [anchor.getDay()] : null,
      day_of_month: repeat === 'monthly' ? anchor.getDate() : null,
      next_run_date: toDateStr(next),
      active: true,
      created_by: currentUser.id
    });
    if (recurError) {
      msg.textContent = `Task assigned, but the repeat schedule couldn't be saved (${recurError.message}). Have you run supabase-migration-v2.sql yet?`;
      msg.className = 'msg err';
      e.target.reset();
      await loadTasks();
      await loadRecurringTasks();
      return;
    }
  }

  msg.textContent = repeat === 'none' ? 'Task assigned.' : 'Task assigned — it will repeat automatically from here on.';
  msg.className = 'msg ok';
  e.target.reset();
  await loadTasks();
  await loadRecurringTasks();
});

// ---------- add employee modal ----------
$('open-add-employee').addEventListener('click', () => {
  $('ae-msg').textContent = '';
  $('add-employee-form').reset();
  $('ae-theme-swatches').querySelectorAll('.swatch').forEach(s => s.classList.remove('selected'));
  $('ae-theme-swatches').querySelector('[data-theme="navy"]').classList.add('selected');
  $('ae-theme').value = 'navy';
  $('add-employee-modal').classList.remove('hidden');
});
$('ae-cancel').addEventListener('click', () => $('add-employee-modal').classList.add('hidden'));

$('ae-theme-swatches').querySelectorAll('.swatch').forEach(swatch => {
  swatch.addEventListener('click', () => {
    $('ae-theme-swatches').querySelectorAll('.swatch').forEach(s => s.classList.remove('selected'));
    swatch.classList.add('selected');
    $('ae-theme').value = swatch.dataset.theme;
  });
});

$('add-employee-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('ae-msg');
  msg.textContent = 'Creating account...';
  msg.className = 'msg';

  const full_name = $('ae-name').value.trim();
  const email = $('ae-email').value.trim();
  const password = $('ae-password').value;
  const designation = $('ae-designation').value.trim();
  const department = $('ae-department').value.trim();
  const mobile = $('ae-mobile').value.trim();
  const village = $('ae-village')?.value.trim() || null;
  const block = $('ae-block')?.value.trim() || null;
  const card_theme = $('ae-theme').value;
  const card_bg = $('ae-bg').value;

  // Use the secondary client so we don't disturb the boss's session
  const { data, error } = await sbAdmin.auth.signUp({ email, password });
  if (error) {
    msg.textContent = error.message;
    msg.className = 'msg err';
    return;
  }
  if (!data.user) {
    msg.textContent = 'Email confirmation is required in Supabase settings — please disable "Confirm email" (see setup guide) and try again.';
    msg.className = 'msg err';
    return;
  }

  const { error: profileError } = await sbAdmin.from('profiles').insert({
    id: data.user.id,
    full_name,
    email,
    role: 'employee',
    designation, department, mobile, village, block, card_theme, card_bg
  });

  if (profileError) {
    msg.textContent = profileError.message;
    msg.className = 'msg err';
    return;
  }

  msg.textContent = 'Employee added!';
  msg.className = 'msg ok';
  await loadEmployees();
  await Promise.all(
    employeesCache
      .filter(e => e.id !== data.user.id)
      .map(e => createNotification(e.id, 'employee_added', 'New teammate joined', `${full_name} joined the team`))
  );
  setTimeout(() => $('add-employee-modal').classList.add('hidden'), 800);
});

// ---------- PDF export ----------
$('download-pdf-btn').addEventListener('click', async () => {
  const btn = $('download-pdf-btn');
  btn.disabled = true;
  const originalText = btn.textContent;
  btn.textContent = 'Generating PDF...';

  try {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape' });

    doc.setFontSize(16);
    const pdfTitle = typeof BRAND !== 'undefined' ? `${BRAND.APP_NAME} — Task Report` : 'Work Management — Task Report';
    doc.text(pdfTitle, 14, 16);
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`Generated ${new Date().toLocaleString()}`, 14, 22);

    const rows = allTasksCache.map(t => {
      const meta = statusMeta(t);
      const isComplete = t.status === 'complete' && t.completed_at;
      return [
        t.employee?.full_name || 'Unassigned',
        t.title,
        formatDate(t.deadline),
        meta.label,
        formatDate(t.created_at),
        isComplete ? formatDateTime(t.completed_at) : '-'
      ];
    });

    doc.autoTable({
      head: [['Employee', 'Task', 'Deadline', 'Status', 'Assigned', 'Completed']],
      body: rows,
      startY: 28,
      styles: { fontSize: 8.5 },
      headStyles: { fillColor: [27, 30, 35] }
    });

    const fileName = `work-order-report-${new Date().toISOString().slice(0, 10)}.pdf`;

    // On Capacitor native Android, normal browser blob downloads don't trigger in WebView
    if (isNativeApp()) {
      try {
        const Filesystem = getCapacitorPlugin('Filesystem');
        const Share = getCapacitorPlugin('Share');

        if (!Filesystem || typeof Filesystem.writeFile !== 'function') {
          throw new Error('Filesystem plugin is unavailable on this device');
        }

        const pdfBase64 = doc.output('datauristring').split(',')[1];
        const savedFile = await Filesystem.writeFile({
          path: fileName,
          data: pdfBase64,
          directory: 'CACHE',
          recursive: true
        });

        if (Share && typeof Share.share === 'function') {
          await Share.share({
            title: pdfTitle,
            text: `Task report generated on ${new Date().toLocaleDateString()}`,
            url: savedFile.uri,
            dialogTitle: 'Save or Share PDF Report'
          });
        } else {
          alert(`PDF saved successfully to cache: ${fileName}`);
        }
      } catch (nativeErr) {
        const msg = nativeErr?.message || String(nativeErr);
        if (msg.includes('canceled') || msg.includes('cancelled')) {
          console.log('Share dismissed by user');
        } else {
          console.error('Native PDF export error:', nativeErr);
          alert('Native PDF export error: ' + msg + '\nAttempting browser download fallback...');
          doc.save(fileName);
        }
      }
    } else {
      doc.save(fileName);
    }
  } catch (err) {
    console.error('PDF export error:', err);
    alert('Could not export PDF: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
});

// =========================================================
// NOTICES & ANNOUNCEMENTS (visible to boss + all employees)
// =========================================================
let noticesCache = [];
let editingNoticeId = null;
let isNoticeFormExpanded = false;

function toDatetimeLocalValue(date) {
  if (!date) return '';
  const d = new Date(date);
  if (isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hours = pad(d.getHours());
  const mins = pad(d.getMinutes());
  return `${year}-${month}-${day}T${hours}:${mins}`;
}

function formatNoticeEventTime(eventAtStr) {
  if (!eventAtStr) return null;
  const eventDate = new Date(eventAtStr);
  if (isNaN(eventDate.getTime())) return null;

  const now = new Date();
  const diffMs = eventDate.getTime() - now.getTime();
  const diffMins = Math.round(diffMs / 60000);
  const isPassed = diffMs < 0;
  const isUnderOneHour = !isPassed && diffMins <= 60;

  const timeStr = eventDate.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  });

  let badgeText = '';

  if (isUnderOneHour) {
    if (diffMins <= 1) {
      badgeText = 'Starting now';
    } else {
      badgeText = `Starts in ${diffMins} min`;
    }
  } else {
    const todayStr = toDateStr(now);
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = toDateStr(tomorrow);
    const eventDateStr = toDateStr(eventDate);

    if (eventDateStr === todayStr) {
      badgeText = (isPassed ? 'Passed · Today ' : 'Today ') + timeStr;
    } else if (eventDateStr === tomorrowStr) {
      badgeText = 'Tomorrow ' + timeStr;
    } else {
      const dateStr = eventDate.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric'
      });
      badgeText = (isPassed ? 'Passed · ' : '') + `${dateStr}, ${timeStr}`;
    }
  }

  return {
    badgeText,
    isUnderOneHour,
    isPassed,
    timeStr,
    eventDate
  };
}

async function loadNotices() {
  const { data, error } = await sb
    .from('notices')
    .select('*, author:profiles!notices_created_by_fkey(full_name)')
    .order('pinned', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) { console.error(error); return; }
  noticesCache = data || [];
  renderNotices();
}

function formatNoticeRepeatRule(n) {
  if (!n.repeat_type || n.repeat_type === 'none') return null;

  let ruleText = '';
  if (n.repeat_type === 'days') {
    const days = Array.isArray(n.repeat_days) ? [...n.repeat_days].sort((a, b) => a - b) : [];
    if (days.length === 7) {
      ruleText = 'Every day';
    } else if (days.length === 6 && !days.includes(0)) {
      ruleText = 'Mon–Sat';
    } else if (days.length === 5 && !days.includes(0) && !days.includes(6)) {
      ruleText = 'Mon–Fri';
    } else {
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      ruleText = days.map(d => dayNames[d]).filter(Boolean).join(', ') || 'Selected days';
    }
  } else if (n.repeat_type === 'monthly') {
    ruleText = `Monthly on day ${n.repeat_day_of_month || 1}`;
  }

  let timeText = '';
  if (n.event_at) {
    const d = new Date(n.event_at);
    if (!isNaN(d.getTime())) {
      timeText = d.toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit'
      });
    }
  }

  const fullText = timeText ? `${ruleText} · ${timeText}` : ruleText;
  return { ruleText, timeText, fullText };
}

function formatNoticeNextOccurrence(eventAtStr) {
  if (!eventAtStr) return '';
  const d = new Date(eventAtStr);
  if (isNaN(d.getTime())) return '';

  const now = new Date();
  const todayStr = toDateStr(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = toDateStr(tomorrow);
  const eventDateStr = toDateStr(d);

  const timeStr = d.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  });

  if (eventDateStr === todayStr) {
    return 'Today ' + timeStr;
  } else if (eventDateStr === tomorrowStr) {
    return 'Tomorrow ' + timeStr;
  } else {
    const dateStr = d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric'
    });
    return `${dateStr}, ${timeStr}`;
  }
}

function syncRepeatFormUI() {
  const preset = $('notice-repeat-preset')?.value || 'none';
  const domWrap = $('notice-repeat-dom-wrap');
  const daysWrap = $('notice-repeat-days-wrap');
  const remind1440Wrap = $('notice-remind-1440-wrap');
  const remind1440 = $('notice-remind-1440');
  const endsType = $('notice-repeat-ends-type')?.value || 'never';
  const untilInput = $('notice-repeat-until');

  if (domWrap) domWrap.classList.toggle('hidden', preset !== 'monthly');
  if (daysWrap) daysWrap.classList.toggle('hidden', preset !== 'custom_days');

  // Days checkboxes sync for presets
  if (preset === 'every_day') {
    document.querySelectorAll('input[name="notice-day-cb"]').forEach(cb => {
      cb.checked = true;
    });
  } else if (preset === 'mon_sat') {
    document.querySelectorAll('input[name="notice-day-cb"]').forEach(cb => {
      cb.checked = (cb.value !== '0');
    });
  }

  // Ends until date visibility
  if (untilInput) {
    untilInput.classList.toggle('hidden', endsType !== 'on_date');
  }

  // For repeating announcements, disable the "1 day before" reminder
  const isRepeating = (preset !== 'none');
  if (remind1440 && remind1440Wrap) {
    if (isRepeating) {
      remind1440.checked = false;
      remind1440.disabled = true;
      remind1440Wrap.classList.add('is-disabled');
    } else {
      remind1440.disabled = false;
      remind1440Wrap.classList.remove('is-disabled');
    }
  }

  updateNoticeRepeatSummary();
}

function updateNoticeRepeatSummary() {
  const summaryEl = $('notice-repeat-summary');
  if (!summaryEl) return;

  const preset = $('notice-repeat-preset')?.value || 'none';
  if (preset === 'none') {
    summaryEl.textContent = 'Does not repeat';
    return;
  }

  const rawEventVal = $('notice-event-at')?.value;
  let timeStr = 'at scheduled time';
  let isToday = false;
  if (rawEventVal) {
    const d = new Date(rawEventVal);
    if (!isNaN(d.getTime())) {
      timeStr = 'at ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      isToday = (toDateStr(d) === toDateStr(new Date()));
    }
  }

  let repeatText = '';
  if (preset === 'every_day') {
    repeatText = `Repeats every day ${timeStr}`;
  } else if (preset === 'mon_sat') {
    repeatText = `Repeats Mon–Sat ${timeStr}`;
  } else if (preset === 'custom_days') {
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const checked = Array.from(document.querySelectorAll('input[name="notice-day-cb"]:checked'))
      .map(cb => parseInt(cb.value, 10))
      .sort((a, b) => a - b);
    if (checked.length === 0) {
      repeatText = `Repeats on selected days ${timeStr}`;
    } else if (checked.length === 7) {
      repeatText = `Repeats every day ${timeStr}`;
    } else {
      repeatText = `Repeats every ${checked.map(v => dayNames[v]).join(', ')} ${timeStr}`;
    }
  } else if (preset === 'monthly') {
    const dom = parseInt($('notice-repeat-dom')?.value, 10) || 1;
    repeatText = `Repeats monthly on day ${dom} ${timeStr}`;
  }

  const skipOffDays = $('notice-skip-off-days')?.checked;
  if (skipOffDays) {
    repeatText += ', skipping off days';
  }

  const endsType = $('notice-repeat-ends-type')?.value;
  const untilVal = $('notice-repeat-until')?.value;
  if (endsType === 'on_date' && untilVal) {
    const ud = new Date(untilVal);
    if (!isNaN(ud.getTime())) {
      repeatText += `, until ${ud.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
  } else if (isToday) {
    repeatText += ', starting today';
  }

  summaryEl.textContent = repeatText;
}

function renderNotices() {
  const isBoss = currentProfile?.role === 'boss';
  const list = $(isBoss ? 'notice-list-boss' : 'notice-list-emp');
  const tag = $(isBoss ? 'notice-count-tag' : 'notice-count-tag-emp');
  if (!list) return;

  tag.textContent = noticesCache.length;
  list.innerHTML = '';

  if (noticesCache.length === 0) {
    list.innerHTML = '<p class="notice-empty">No notices posted yet.</p>';
    return;
  }

  const categoryIcon = { general: '📢', closure: '🚪', meeting: '📅', holiday: '🎉', maintenance: '🛠️' };

  noticesCache.forEach(n => {
    const when = new Date(n.created_at).toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
    });
    const icon = categoryIcon[n.category] || '📢';
    const isRepeating = Boolean(n.repeat_type && n.repeat_type !== 'none');
    const repeatInfo = isRepeating ? formatNoticeRepeatRule(n) : null;
    const eventBadgeInfo = n.event_at ? formatNoticeEventTime(n.event_at) : null;
    const isPassed = !isRepeating && Boolean(eventBadgeInfo?.isPassed);

    const card = document.createElement('div');
    card.className = 'notice-card' + (n.pinned ? ' pinned' : '') + (isPassed ? ' notice-card-passed' : '');
    card.dataset.noticeId = n.id;

    let timingHtml = '';
    if (isRepeating) {
      const nextStr = formatNoticeNextOccurrence(n.event_at);
      timingHtml = `
        <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:6px 0 4px 0;">
          <div class="notice-repeat-info">🔁 ${escapeHtml(repeatInfo?.fullText || 'Repeating')}</div>
          ${nextStr ? `<div class="notice-event-badge is-upcoming">📅 Next: ${escapeHtml(nextStr)}</div>` : ''}
          ${n.repeat_paused ? `<span class="badge-paused">⏸ Paused</span>` : ''}
        </div>
      `;
    } else if (eventBadgeInfo) {
      const cls = eventBadgeInfo.isUnderOneHour ? 'is-imminent' : (isPassed ? 'is-passed' : 'is-upcoming');
      timingHtml = `<div class="notice-event-badge ${cls}">📅 ${escapeHtml(eventBadgeInfo.badgeText)}</div>`;
    }

    let actionsHtml = '';
    if (isBoss) {
      actionsHtml = `
        <div class="notice-card-actions">
          ${isRepeating ? (
            n.repeat_paused
              ? `<button type="button" class="n-btn n-resume" data-resume-notice="${n.id}" title="Resume reminders" aria-label="Resume reminders">Resume</button>`
              : `<button type="button" class="n-btn n-pause" data-pause-notice="${n.id}" title="Pause reminders" aria-label="Pause reminders">Pause</button>`
          ) : ''}
          ${isRepeating ? `<button type="button" class="n-btn n-stop-repeat" data-stop-repeat="${n.id}" title="Stop repeating" aria-label="Stop repeating">Stop repeating</button>` : ''}
          <button type="button" class="n-edit" data-edit-notice="${n.id}" title="Edit announcement" aria-label="Edit announcement">Edit</button>
          <button type="button" class="n-delete" data-delete-notice="${n.id}" title="Delete announcement" aria-label="Delete announcement">Delete</button>
        </div>
      `;
    }

    card.innerHTML = `
      <div class="n-top">
        <div class="n-title">
          ${n.pinned ? '<span class="n-pin">📌</span>' : ''}
          <span class="n-cat-icon">${icon}</span>
          ${escapeHtml(n.title)}
        </div>
        ${actionsHtml}
      </div>
      ${timingHtml}
      <div class="n-msg">${escapeHtml(n.message)}</div>
      <div class="n-meta">Posted by ${escapeHtml(n.author?.full_name || 'Boss')} · ${when}</div>
    `;
    list.appendChild(card);
  });

  // Attach delete handlers
  list.querySelectorAll('button[data-delete-notice]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ok = confirm('Delete this notice?');
      if (!ok) return;
      btn.disabled = true;
      const { error } = await sb.from('notices').delete().eq('id', btn.dataset.deleteNotice);
      if (error) {
        alert('Could not delete notice: ' + error.message);
        btn.disabled = false;
        return;
      }
      if (editingNoticeId === btn.dataset.deleteNotice) {
        cancelNoticeEdit();
      }
      await loadNotices();
    });
  });

  // Attach edit handlers
  list.querySelectorAll('button[data-edit-notice]').forEach(btn => {
    btn.addEventListener('click', () => {
      startEditNotice(btn.dataset.editNotice);
    });
  });

  // Attach pause handlers
  list.querySelectorAll('button[data-pause-notice]').forEach(btn => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const { error } = await sb.from('notices').update({ repeat_paused: true }).eq('id', btn.dataset.pauseNotice);
      if (error) {
        alert('Could not pause repeating: ' + error.message);
        btn.disabled = false;
        return;
      }
      await loadNotices();
    });
  });

  // Attach resume handlers
  list.querySelectorAll('button[data-resume-notice]').forEach(btn => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const { error } = await sb.from('notices').update({ repeat_paused: false }).eq('id', btn.dataset.resumeNotice);
      if (error) {
        alert('Could not resume repeating: ' + error.message);
        btn.disabled = false;
        return;
      }
      await loadNotices();
    });
  });

  // Attach stop-repeat handlers
  list.querySelectorAll('button[data-stop-repeat]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ok = confirm('Stop repeating for this announcement? Future reminders will be cancelled.');
      if (!ok) return;
      btn.disabled = true;
      const { error } = await sb.from('notices').update({
        repeat_type: 'none',
        event_at: null,
        reminded_offsets: []
      }).eq('id', btn.dataset.stopRepeat);
      if (error) {
        alert('Could not stop repeating: ' + error.message);
        btn.disabled = false;
        return;
      }
      await loadNotices();
    });
  });
}

function startEditNotice(noticeId) {
  const n = noticesCache.find(x => x.id === noticeId);
  if (!n) return;

  editingNoticeId = noticeId;
  $('notice-edit-id').value = noticeId;
  $('notice-title').value = n.title || '';
  $('notice-category').value = n.category || 'general';
  $('notice-message').value = n.message || '';
  $('notice-pinned').checked = Boolean(n.pinned);

  if (n.event_at) {
    $('notice-event-at').value = toDatetimeLocalValue(n.event_at);
  } else {
    $('notice-event-at').value = '';
  }

  const offsets = Array.isArray(n.remind_offsets) ? n.remind_offsets : [0];
  $('notice-remind-0').checked = offsets.includes(0);
  $('notice-remind-15').checked = offsets.includes(15);
  $('notice-remind-60').checked = offsets.includes(60);
  $('notice-remind-1440').checked = offsets.includes(1440);

  // Populate repeat controls
  const presetSelect = $('notice-repeat-preset');
  const domInput = $('notice-repeat-dom');
  const endsSelect = $('notice-repeat-ends-type');
  const untilInput = $('notice-repeat-until');
  const skipOffDaysCb = $('notice-skip-off-days');

  if (n.repeat_type === 'monthly') {
    if (presetSelect) presetSelect.value = 'monthly';
    if (domInput) domInput.value = n.repeat_day_of_month || 1;
  } else if (n.repeat_type === 'days') {
    const days = Array.isArray(n.repeat_days) ? [...n.repeat_days].sort((a, b) => a - b) : [];
    if (days.length === 7) {
      if (presetSelect) presetSelect.value = 'every_day';
    } else if (days.length === 6 && !days.includes(0)) {
      if (presetSelect) presetSelect.value = 'mon_sat';
    } else {
      if (presetSelect) presetSelect.value = 'custom_days';
      document.querySelectorAll('input[name="notice-day-cb"]').forEach(cb => {
        cb.checked = days.includes(parseInt(cb.value, 10));
      });
    }
  } else {
    if (presetSelect) presetSelect.value = 'none';
  }

  if (skipOffDaysCb) {
    skipOffDaysCb.checked = (n.skip_off_days !== false);
  }

  if (n.repeat_until) {
    if (endsSelect) endsSelect.value = 'on_date';
    if (untilInput) untilInput.value = n.repeat_until;
  } else {
    if (endsSelect) endsSelect.value = 'never';
    if (untilInput) untilInput.value = '';
  }

  syncRepeatFormUI();

  // Notify now default: checked for meeting category, unchecked otherwise
  $('notice-notify-now').checked = (n.category === 'meeting');

  // Show edit banner with note
  $('notice-edit-banner')?.classList.remove('hidden');
  $('notice-submit-btn').textContent = 'Save Changes';
  $('notice-cancel-btn')?.classList.remove('hidden');

  // Expand form wrap if hidden
  toggleNoticeForm(true);

  const wrap = $('notice-form-wrap');
  if (wrap) {
    wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  setTimeout(() => $('notice-title')?.focus(), 150);
}

function cancelNoticeEdit() {
  editingNoticeId = null;
  const form = $('notice-form');
  if (form) form.reset();
  $('notice-edit-id').value = '';
  $('notice-edit-banner')?.classList.add('hidden');
  $('notice-submit-btn').textContent = 'Post announcement';
  $('notice-cancel-btn')?.classList.add('hidden');
  $('notice-remind-0').checked = true;
  $('notice-remind-15').checked = true;
  $('notice-remind-60').checked = false;
  $('notice-remind-1440').checked = false;
  $('notice-notify-now').checked = ($('notice-category')?.value === 'meeting');

  const presetSelect = $('notice-repeat-preset');
  if (presetSelect) presetSelect.value = 'none';
  const endsSelect = $('notice-repeat-ends-type');
  if (endsSelect) endsSelect.value = 'never';
  const untilInput = $('notice-repeat-until');
  if (untilInput) untilInput.value = '';
  const skipOffDaysCb = $('notice-skip-off-days');
  if (skipOffDaysCb) skipOffDaysCb.checked = true;

  syncRepeatFormUI();

  const msg = $('notice-msg');
  if (msg) { msg.textContent = ''; msg.className = 'msg'; }
}

function toggleNoticeForm(forceOpen) {
  const wrap = $('notice-form-wrap');
  const icon = $('notice-toggle-icon');
  const text = $('notice-toggle-text');
  if (!wrap) return;

  if (typeof forceOpen === 'boolean') {
    isNoticeFormExpanded = forceOpen;
  } else {
    isNoticeFormExpanded = !isNoticeFormExpanded;
  }

  wrap.classList.toggle('hidden', !isNoticeFormExpanded);
  if (icon) icon.textContent = isNoticeFormExpanded ? '▲' : '➕';
  if (text) text.textContent = isNoticeFormExpanded ? 'Hide Form' : 'New Announcement';
}

async function highlightAnnouncement(noticeId) {
  showPage('dashboard');
  if (!noticesCache || noticesCache.length === 0) {
    await loadNotices();
  }
  const isBoss = currentProfile?.role === 'boss';
  const list = $(isBoss ? 'notice-list-boss' : 'notice-list-emp');
  if (!list) return;

  let card = noticeId ? list.querySelector(`[data-notice-id="${noticeId}"]`) : null;
  if (!card) {
    card = list.firstElementChild;
  }
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.remove('notice-card-highlight');
    void card.offsetWidth;
    card.classList.add('notice-card-highlight');
    setTimeout(() => {
      card.classList.remove('notice-card-highlight');
    }, 3500);
  }
}

// Wire form buttons & category changes
$('notice-cancel-btn')?.addEventListener('click', cancelNoticeEdit);
$('notice-cancel-banner-btn')?.addEventListener('click', cancelNoticeEdit);
$('notice-toggle-form-btn')?.addEventListener('click', () => toggleNoticeForm());

$('notice-repeat-preset')?.addEventListener('change', syncRepeatFormUI);
$('notice-repeat-dom')?.addEventListener('input', updateNoticeRepeatSummary);
$('notice-repeat-ends-type')?.addEventListener('change', syncRepeatFormUI);
$('notice-repeat-until')?.addEventListener('change', updateNoticeRepeatSummary);
$('notice-skip-off-days')?.addEventListener('change', updateNoticeRepeatSummary);
document.querySelectorAll('input[name="notice-day-cb"]').forEach(cb => {
  cb.addEventListener('change', updateNoticeRepeatSummary);
});
$('notice-event-at')?.addEventListener('change', (e) => {
  if (e.target.value) {
    const d = new Date(e.target.value);
    if (!isNaN(d.getTime())) {
      const domInput = $('notice-repeat-dom');
      if (domInput && (!domInput.value || domInput.value === '1')) {
        const dom = Math.min(28, Math.max(1, d.getDate()));
        domInput.value = dom;
      }
    }
  }
  updateNoticeRepeatSummary();
});

$('notice-category')?.addEventListener('change', (e) => {
  const isMeeting = e.target.value === 'meeting';
  const notifyNowEl = $('notice-notify-now');
  if (notifyNowEl) {
    notifyNowEl.checked = isMeeting;
  }
});

$('notice-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('notice-msg');
  msg.textContent = '';
  msg.className = 'msg';

  const title = $('notice-title').value.trim();
  const message = $('notice-message').value.trim();
  const pinned = $('notice-pinned').checked;
  const category = $('notice-category').value;
  const rawEventVal = $('notice-event-at')?.value;
  const notifyNow = Boolean($('notice-notify-now')?.checked);

  const preset = $('notice-repeat-preset')?.value || 'none';
  let repeatType = 'none';
  let repeatDays = [];
  let repeatDom = null;
  let repeatUntil = null;
  let skipOffDays = Boolean($('notice-skip-off-days')?.checked);

  if (rawEventVal && preset !== 'none') {
    if (preset === 'every_day') {
      repeatType = 'days';
      repeatDays = [0, 1, 2, 3, 4, 5, 6];
    } else if (preset === 'mon_sat') {
      repeatType = 'days';
      repeatDays = [1, 2, 3, 4, 5, 6];
    } else if (preset === 'custom_days') {
      repeatType = 'days';
      repeatDays = Array.from(document.querySelectorAll('input[name="notice-day-cb"]:checked'))
        .map(cb => parseInt(cb.value, 10))
        .sort((a, b) => a - b);
      if (repeatDays.length === 0) {
        msg.textContent = 'Please select at least one day of the week for repeating.';
        msg.className = 'msg err';
        return;
      }
      if (skipOffDays && repeatDays.length === 1 && repeatDays[0] === 0) {
        msg.textContent = 'Cannot repeat only on Sundays when skipping Sundays and holidays.';
        msg.className = 'msg err';
        return;
      }
    } else if (preset === 'monthly') {
      repeatType = 'monthly';
      repeatDom = parseInt($('notice-repeat-dom')?.value, 10) || 1;
      if (repeatDom < 1 || repeatDom > 28) {
        msg.textContent = 'Day of month must be between 1 and 28.';
        msg.className = 'msg err';
        return;
      }
    }

    const endsType = $('notice-repeat-ends-type')?.value;
    if (endsType === 'on_date') {
      const untilVal = $('notice-repeat-until')?.value;
      if (!untilVal) {
        msg.textContent = 'Please select an end date for the repeating announcement.';
        msg.className = 'msg err';
        return;
      }
      repeatUntil = untilVal;
    }
  }

  let eventAtIso = null;
  if (rawEventVal) {
    const d = new Date(rawEventVal);
    if (isNaN(d.getTime())) {
      msg.textContent = 'Invalid meeting / event date and time.';
      msg.className = 'msg err';
      return;
    }
    // For repeating ones, a start time that already passed today is allowed (the database moves it to the next valid time);
    // for one-time events it must stay in the future.
    if (repeatType === 'none' && d.getTime() <= Date.now()) {
      msg.textContent = 'Meeting / event date and time must be in the future.';
      msg.className = 'msg err';
      return;
    }
    eventAtIso = d.toISOString();
  }

  // Collect checked reminder offsets
  const remindOffsets = [];
  if ($('notice-remind-0')?.checked) remindOffsets.push(0);
  if ($('notice-remind-15')?.checked) remindOffsets.push(15);
  if ($('notice-remind-60')?.checked) remindOffsets.push(60);
  if (repeatType === 'none' && $('notice-remind-1440')?.checked) remindOffsets.push(1440);
  if (eventAtIso && remindOffsets.length === 0) {
    remindOffsets.push(0);
  }

  const submitBtn = $('notice-submit-btn');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const wasEditing = Boolean(editingNoticeId);
    let savedNoticeId = editingNoticeId;
    let savedRecord = null;

    if (editingNoticeId) {
      // Update existing announcement
      const { data: updated, error } = await sb.from('notices').update({
        title,
        message,
        pinned,
        category,
        event_at: eventAtIso,
        remind_offsets: remindOffsets,
        repeat_type: repeatType,
        repeat_days: repeatDays,
        repeat_day_of_month: repeatDom,
        repeat_until: repeatUntil,
        skip_off_days: skipOffDays
      }).eq('id', editingNoticeId).select('id, event_at, repeat_type').single();

      if (error) throw error;
      savedRecord = updated;
    } else {
      // Create new announcement
      const { data: inserted, error } = await sb.from('notices').insert({
        title,
        message,
        pinned,
        category,
        event_at: eventAtIso,
        remind_offsets: remindOffsets,
        repeat_type: repeatType,
        repeat_days: repeatDays,
        repeat_day_of_month: repeatDom,
        repeat_until: repeatUntil,
        skip_off_days: skipOffDays,
        repeat_paused: false,
        created_by: currentUser.id
      }).select('id, event_at, repeat_type').single();

      if (error) throw error;
      savedRecord = inserted;
      savedNoticeId = inserted?.id;
    }

    // Immediately notify employees if checkbox was checked
    if (notifyNow && savedNoticeId) {
      let empList = employeeDirectoryCache;
      if (!empList || empList.length === 0) {
        const { data: emps } = await sb.from('profiles').select('id').eq('role', 'employee');
        empList = emps || [];
      }
      if (empList.length > 0) {
        const notifs = empList.map(emp => ({
          user_id: emp.id,
          type: 'announcement',
          notice_id: savedNoticeId,
          title: (category === 'meeting' ? '📅 Meeting: ' : '📢 Announcement: ') + title,
          message: message.slice(0, 200)
        }));
        await sb.from('notifications').insert(notifs);
      }
    }

    // Read back saved event_at to show the real "Next: ..." time
    let successMsg = wasEditing ? 'Announcement updated successfully.' : 'Announcement posted successfully.';
    if (repeatType !== 'none' && savedRecord?.event_at) {
      const realNextStr = formatNoticeNextOccurrence(savedRecord.event_at);
      if (realNextStr) {
        successMsg += ` Next: ${realNextStr}`;
      }
    }

    cancelNoticeEdit();
    msg.textContent = successMsg;
    msg.className = 'msg ok';

    await loadNotices();
  } catch (err) {
    console.error('Error saving announcement:', err);
    msg.textContent = err?.message || 'Could not save announcement';
    msg.className = 'msg err';
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
});

// =========================================================
// EMPLOYEE DASHBOARD
// =========================================================
let employeeDirectoryCache = [];

async function loadEmployeeData() {
  // fetch every task (the shared clipboard), newest deadline first
  const { data, error } = await sb
    .from('tasks')
    .select('*, employee:profiles!tasks_assigned_to_fkey(full_name)')
    .order('deadline', { ascending: true });

  if (error) { console.error(error); return; }
  allTasksCache = data || [];

  // also fetch the employee directory, so "not related to me" has someone to pick from
  // (also carries last_seen_at, used by the Team Status panel below)
  const { data: dir } = await sb
    .from('profiles')
    .select('id, full_name, last_seen_at')
    .eq('role', 'employee');
  employeeDirectoryCache = dir || [];

  await loadNotices();
  renderMyIdCard();
  await renderWorkInbox();
  renderEmployeeOfMonth();
  renderTeamStatus();
  renderHolidayWidget();
  renderEmployeeStatCards();
  await loadMyFiles();
  if (typeof loadMySurveys === 'function') await loadMySurveys();
  await checkDeadlineNotifications();
  await loadNotifications();
  loadRecentActivityFeed();
  if (currentAppPage === 'calendar') renderCalendarPage();
}

function renderEmployeeStatCards() {
  if (!$('es-my-tasks')) return;

  const myTasks = allTasksCache.filter(t => t.assigned_to === currentUser.id);
  const pending = myTasks.filter(t => t.status === 'assigned' || t.status === 'accepted').length;
  const inProgress = myTasks.filter(t => t.status === 'in_progress').length;
  $('es-my-tasks').textContent = pending + inProgress;
  $('es-my-tasks-pending').textContent = pending;
  $('es-my-tasks-inprogress').textContent = inProgress;

  const now = new Date();
  const thisMonthCount = myTasks.filter(t => t.status === 'complete' && t.completed_at &&
    new Date(t.completed_at).getFullYear() === now.getFullYear() &&
    new Date(t.completed_at).getMonth() === now.getMonth()).length;
  const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonthCount = myTasks.filter(t => t.status === 'complete' && t.completed_at &&
    new Date(t.completed_at).getFullYear() === lastMonthDate.getFullYear() &&
    new Date(t.completed_at).getMonth() === lastMonthDate.getMonth()).length;
  $('es-completed').textContent = thisMonthCount;
  const trendEl = $('es-completed-trend');
  if (lastMonthCount === 0) {
    trendEl.textContent = thisMonthCount > 0 ? 'New' : '—';
  } else {
    const pct = Math.round(((thisMonthCount - lastMonthCount) / lastMonthCount) * 100);
    trendEl.textContent = `${pct >= 0 ? '↑' : '↓'} ${Math.abs(pct)}%`;
  }

  const total = employeeDirectoryCache.length;
  const online = employeeDirectoryCache.filter(e => getOnlineStatus(e.last_seen_at).online).length;
  $('es-team').textContent = total;
  $('es-team-online').textContent = online;
  $('es-team-offline').textContent = total - online;

  const todayStr = toDateStr(new Date());
  const weekAhead = toDateStr(addDays(new Date(), 7));
  const openMyTasks = myTasks.filter(t => t.status !== 'complete');
  const dueToday = openMyTasks.filter(t => t.deadline === todayStr).length;
  const dueThisWeek = openMyTasks.filter(t => t.deadline > todayStr && t.deadline <= weekAhead).length;
  $('es-deadlines').textContent = dueToday + dueThisWeek;
  $('es-deadlines-today').textContent = dueToday;
  $('es-deadlines-week').textContent = dueThisWeek;
  const dlSub = $('es-deadlines-sub');
  if (dlSub) dlSub.textContent = `${dueToday} Today · ${dueThisWeek} This Week`;
}

function openFullTasksModal(employeeId, employeeName) {
  $('full-tasks-title').textContent = `${employeeName}'s full task history`;
  const listEl = $('full-tasks-list');

  const tasks = allTasksCache
    .filter(t => t.assigned_to === employeeId)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  if (tasks.length === 0) {
    listEl.innerHTML = '<p class="full-tasks-empty">No tasks assigned yet.</p>';
  } else {
    listEl.innerHTML = tasks.map(t => {
      const meta = statusMeta(t);
      const metaText = t.status === 'complete' && t.completed_at
        ? `Completed ${formatDateTime(t.completed_at)}`
        : `Due ${formatDate(t.deadline)}`;
      return `
        <div class="full-task-row ${meta.cls}">
          <div class="ftr-info">
            <div class="ftr-title" title="${escapeHtml(t.title)}">${escapeHtml(t.title)}</div>
            <div class="ftr-meta">${metaText}</div>
          </div>
          <span class="ftr-badge">${meta.icon} ${meta.label}</span>
        </div>
      `;
    }).join('');
  }

  $('full-tasks-modal').classList.remove('hidden');
}

$('full-tasks-close').addEventListener('click', () => $('full-tasks-modal').classList.add('hidden'));

function renderMyIdCard() {
  const strip = $('employee-id-strip');
  if (!strip || !currentProfile) return;

  const theme = currentProfile.card_theme || 'navy';
  const bg = currentProfile.card_bg || 'mesh';

  const myTasks = allTasksCache.filter(t => t.assigned_to === currentUser.id);
  const completed = myTasks.filter(t => t.status === 'complete').length;
  const pending = myTasks.filter(t => t.status !== 'complete').length;
  const productivity = myTasks.length ? Math.round((completed / myTasks.length) * 100) : 0;

  strip.innerHTML = `
    <div class="id-card theme-${theme} bg-${bg}">
      <div class="ic-bg"></div>
      <div class="ic-glare"></div>
      <div class="ic-content">
        <div class="ic-top">
          <div class="ic-avatar">${getInitials(currentProfile.full_name)}</div>
        </div>
        <div class="ic-code">${employeeCode(currentProfile)}</div>
        <div class="ic-name">${escapeHtml(currentProfile.full_name)}</div>
        ${currentProfile.designation ? `<div class="ic-details"><div class="ic-row ic-designation"><span class="ic-icon">💼</span>${escapeHtml(currentProfile.designation)}</div></div>` : ''}
        <div class="mini-stats">
          <div class="m-stat"><div class="m-val">${completed}</div><div class="m-label">Completed</div></div>
          <div class="m-stat"><div class="m-val">${pending}</div><div class="m-label">Pending</div></div>
          <div class="m-stat"><div class="m-val">${productivity}%</div><div class="m-label">Productivity</div></div>
        </div>
        <div class="ic-footer"><span class="ic-status-dot ${getOnlineStatus(currentProfile.last_seen_at).online ? '' : 'offline'}"></span>${escapeHtml(getOnlineStatus(currentProfile.last_seen_at).label)}</div>
      </div>
    </div>
  `;
  attachCardTilt(strip.querySelector('.id-card'));
  strip.querySelector('.id-card').addEventListener('click', () => {
    openFullTasksModal(currentUser.id, currentProfile.full_name);
  });
}

// =========================================================
// WORK INBOX (employee dashboard) — replaces the old flat "Team clipboard"
// =========================================================
let inboxScope = 'mine';   // 'mine' | 'everyone'
let inboxTab = 'new';      // 'new' | 'in_progress' | 'completed' | 'archived'

function taskBucket(t) {
  if (t.status === 'complete') {
    const ageDays = t.completed_at ? (Date.now() - new Date(t.completed_at).getTime()) / 86400000 : 999;
    return ageDays > 7 ? 'archived' : 'completed';
  }
  return t.status === 'assigned' ? 'new' : 'in_progress'; // accepted or in_progress
}

let woNumberMap = null;
function getWoNumber(task) {
  if (!woNumberMap) {
    const sorted = [...allTasksCache].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    woNumberMap = new Map();
    sorted.forEach((t, i) => woNumberMap.set(t.id, `WO-${new Date(t.created_at).getFullYear()}-${1000 + i}`));
  }
  return woNumberMap.get(task.id) || 'WO-0000-0000';
}

function daysLeftInfo(task) {
  if (task.status === 'complete') return null;
  const deadline = parseDateStr(task.deadline);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((deadline - today) / 86400000);
  if (days < 0) return { text: `${Math.abs(days)}d overdue`, overdue: true };
  if (days === 0) return { text: 'Due today', overdue: false };
  if (days === 1) return { text: '1 day left', overdue: false };
  return { text: `${days} days left`, overdue: false };
}

let ticketCommentCounts = {};
async function fetchTicketCommentCounts(taskIds) {
  ticketCommentCounts = {};
  if (!taskIds.length) return;
  const { data, error } = await sb.from('task_comments').select('task_id, attachment_url').in('task_id', taskIds);
  if (error || !data) return;
  data.forEach(c => {
    if (!ticketCommentCounts[c.task_id]) ticketCommentCounts[c.task_id] = { comments: 0, files: 0 };
    ticketCommentCounts[c.task_id].comments++;
    if (c.attachment_url) ticketCommentCounts[c.task_id].files++;
  });
}

let inboxScopeSide = 'mine';
let inboxTabSide = 'new';

async function renderWorkInbox() {
  woNumberMap = null; // recompute fresh each time, in case tasks changed

  // ---- dashboard-embedded Work Inbox ----
  const grid = $('my-tickets');
  if (grid) {
    const scoped = inboxScope === 'mine'
      ? allTasksCache.filter(t => t.assigned_to === currentUser.id)
      : allTasksCache;

    const buckets = { new: [], in_progress: [], completed: [], archived: [] };
    scoped.forEach(t => buckets[taskBucket(t)].push(t));

    Object.keys(buckets).forEach(key => {
      const el = $('tab-count-' + key);
      if (el) el.textContent = buckets[key].length;
    });
    $('my-task-count').textContent = scoped.length;
    updateSidebarInboxBadge();

    const visible = buckets[inboxTab] || [];
    await fetchTicketCommentCounts(visible.map(t => t.id));
    renderMyTickets(visible, 'my-tickets', false);
  }

  // ---- dedicated sidebar Work Inbox page (split list + detail) ----
  const gridSide = $('my-tickets-side');
  if (gridSide) {
    const scopedSide = inboxScopeSide === 'mine'
      ? allTasksCache.filter(t => t.assigned_to === currentUser.id)
      : allTasksCache;

    const bucketsSide = { new: [], in_progress: [], completed: [], archived: [] };
    scopedSide.forEach(t => bucketsSide[taskBucket(t)].push(t));

    Object.keys(bucketsSide).forEach(key => {
      const el = $('tab-count-' + key + '-side');
      if (el) el.textContent = bucketsSide[key].length;
    });
    $('my-task-count-side').textContent = scopedSide.length;

    const visibleSide = bucketsSide[inboxTabSide] || [];
    await fetchTicketCommentCounts(visibleSide.map(t => t.id));
    renderMyTickets(visibleSide, 'my-tickets-side', true);
  }
}

document.querySelectorAll('.inbox-scope-btn[data-scope-side]').forEach(btn => {
  btn.addEventListener('click', () => {
    inboxScopeSide = btn.dataset.scopeSide;
    document.querySelectorAll('[data-scope-side]').forEach(b => b.classList.toggle('active', b === btn));
    renderWorkInbox();
  });
});
document.querySelectorAll('.inbox-tab[data-tab-side]').forEach(btn => {
  btn.addEventListener('click', () => {
    inboxTabSide = btn.dataset.tabSide;
    document.querySelectorAll('[data-tab-side]').forEach(b => b.classList.toggle('active', b === btn));
    renderWorkInbox();
  });
});

document.querySelectorAll('.inbox-scope-btn[data-scope]').forEach(btn => {
  btn.addEventListener('click', () => {
    inboxScope = btn.dataset.scope;
    document.querySelectorAll('.inbox-scope-btn[data-scope]').forEach(b => b.classList.toggle('active', b === btn));
    renderWorkInbox();
  });
});
document.querySelectorAll('.inbox-tab[data-tab]').forEach(btn => {
  btn.addEventListener('click', () => {
    inboxTab = btn.dataset.tab;
    document.querySelectorAll('.inbox-tab[data-tab]').forEach(b => b.classList.toggle('active', b === btn));
    renderWorkInbox();
  });
});

function renderMyTickets(tasks, targetId = 'my-tickets', inline = false) {
  const grid = $(targetId);
  if (!grid) return;
  grid.innerHTML = '';

  if (tasks.length === 0) {
    grid.innerHTML = '<p style="color:#5B6472;font-style:italic;">Nothing here right now.</p>';
    return;
  }

  tasks.forEach(t => {
    const meta = statusMeta(t);
    const isMine = t.assigned_to === currentUser.id;
    const assigneeName = isMine ? currentProfile.full_name : (t.employee?.full_name || 'someone else');

    let actionsHtml = '';
    if (isMine) {
      if (t.status === 'assigned') {
        actionsHtml = `
          <div class="actions">
            <button class="btn-primary" data-accept="${t.id}">✅ Accept</button>
            <button class="btn-secondary-small" data-reassign="${t.id}">Not related to me</button>
          </div>`;
      } else if (t.status === 'accepted') {
        actionsHtml = `
          <div class="actions">
            <button class="btn-primary" data-start="${t.id}">▶️ Start work</button>
          </div>`;
      } else if (t.status === 'in_progress') {
        actionsHtml = `
          <div class="actions">
            <button class="btn-primary" data-complete="${t.id}">✔️ Mark complete</button>
          </div>`;
      }
    }

    const card = document.createElement('div');
    card.className = 'ticket status-' + meta.cls + (isMine ? '' : ' readonly') + (inline ? ' ticket-clickable' : '');
    if (inline) card.dataset.taskId = t.id;
    const dl = daysLeftInfo(t);
    const counts = ticketCommentCounts[t.id] || { comments: 0, files: 0 };
    card.innerHTML = `
      <div class="stamp ${meta.cls}">${meta.icon} ${meta.label}</div>
      <span class="wo-number">${getWoNumber(t)}</span>
      <div class="assignee"><span class="chip ${getAvatarColorClass(assigneeName)}">${getInitials(assigneeName)}</span>${isMine ? 'Assigned to you' : 'Assigned to ' + escapeHtml(t.employee?.full_name || 'someone else')}</div>
      <h3>${escapeHtml(t.title)}</h3>
      ${t.description && !inline ? `<p class="desc">${escapeHtml(t.description)}</p>` : ''}
      <div class="meta ${isOverdue(t) ? 'overdue' : ''}">Deadline: ${formatDate(t.deadline)}${dl ? ` &nbsp;·&nbsp; <span class="days-left ${dl.overdue ? 'overdue' : ''}">⏱ ${dl.text}</span>` : ''}</div>
      ${t.status === 'complete' ? `<div class="meta">Completed ${formatDate(t.completed_at)}</div>` : ''}
      <div class="ticket-counts">
        <span>📎 ${counts.files} File${counts.files === 1 ? '' : 's'}</span>
        <span>💬 ${counts.comments} Comment${counts.comments === 1 ? '' : 's'}</span>
      </div>
      ${inline ? '' : `
      <div style="margin-bottom:10px;display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn-text-small" data-history="${t.id}" data-title="${escapeHtml(t.title)}">View history</button>
        <button class="btn-text-small" data-comments="${t.id}" data-title="${escapeHtml(t.title)}">💬 Comments</button>
      </div>`}
      ${actionsHtml}
    `;
    grid.appendChild(card);
  });

  if (inline) {
    grid.querySelectorAll('.ticket-clickable').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('button')) return; // let action buttons handle their own clicks
        openInlineTaskDetail(card.dataset.taskId);
      });
    });
  }

  grid.querySelectorAll('button[data-accept]').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      btn.disabled = true;
      btn.textContent = 'Accepting...';
      const taskId = btn.dataset.accept;
      const { error } = await sb.from('tasks')
        .update({ status: 'accepted', accepted_at: new Date().toISOString() })
        .eq('id', taskId).eq('assigned_to', currentUser.id);
      if (error) { alert('Could not update task: ' + error.message); btn.disabled = false; btn.textContent = '✅ Accept'; return; }
      await sb.from('task_events').insert({ task_id: taskId, event_type: 'accepted', actor: currentUser.id });
      const t = allTasksCache.find(x => x.id === taskId);
      if (t) await notifyBoss('task_accepted', 'Task accepted', `${currentProfile.full_name} accepted the task: "${t.title}"`, taskId);
      await loadEmployeeData();
      if (inline) openInlineTaskDetail(taskId);
    });
  });

  grid.querySelectorAll('button[data-start]').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      btn.disabled = true;
      btn.textContent = 'Starting...';
      const taskId = btn.dataset.start;
      const { error } = await sb.from('tasks')
        .update({ status: 'in_progress', started_at: new Date().toISOString() })
        .eq('id', taskId).eq('assigned_to', currentUser.id);
      if (error) { alert('Could not update task: ' + error.message); btn.disabled = false; btn.textContent = '▶️ Start work'; return; }
      await sb.from('task_events').insert({ task_id: taskId, event_type: 'started', actor: currentUser.id });
      const t = allTasksCache.find(x => x.id === taskId);
      if (t) await notifyBoss('task_started', 'Work started', `${currentProfile.full_name} started work on: "${t.title}"`, taskId);
      await loadEmployeeData();
      if (inline) openInlineTaskDetail(taskId);
    });
  });

  grid.querySelectorAll('button[data-complete]').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      btn.disabled = true;
      btn.textContent = 'Saving...';
      const taskId = btn.dataset.complete;
      const { error } = await sb
        .from('tasks')
        .update({ status: 'complete', completed_at: new Date().toISOString() })
        .eq('id', taskId)
        .eq('assigned_to', currentUser.id);
      if (error) {
        alert('Could not update task: ' + error.message);
        btn.disabled = false;
        btn.textContent = '✔️ Mark complete';
        return;
      }
      await sb.from('task_events').insert({ task_id: taskId, event_type: 'completed', actor: currentUser.id });
      const t = allTasksCache.find(x => x.id === taskId);
      if (t) await notifyBoss('task_completed', 'Task completed', `${currentProfile.full_name} completed: "${t.title}"`, taskId);
      await loadEmployeeData();
      if (inline) openInlineTaskDetail(taskId);
    });
  });

  grid.querySelectorAll('button[data-reassign]').forEach(btn => {
    btn.addEventListener('click', (e) => { e.stopPropagation(); openReassignModal(btn.dataset.reassign); });
  });

  grid.querySelectorAll('button[data-history]').forEach(btn => {
    btn.addEventListener('click', (e) => { e.stopPropagation(); openHistoryModal(btn.dataset.history, btn.dataset.title); });
  });

  grid.querySelectorAll('button[data-comments]').forEach(btn => {
    btn.addEventListener('click', (e) => { e.stopPropagation(); openCommentsModal(btn.dataset.comments, btn.dataset.title); });
  });
}

// =========================================================
// Inline task detail panel (dedicated sidebar Work Inbox page)
// =========================================================
let inlineDetailTaskId = null;
let currentDetailTaskId = null;
let currentDetailOptions = null;

function openInlineTaskDetail(taskId) {
  return openTaskDetail(taskId, { source: 'inbox' });
}

function openFullscreenDetailPanel() {
  const panel = $('inbox-detail-panel');
  if (!panel) return;
  if (panel.parentElement !== document.body) {
    document.body.appendChild(panel);
  }
  panel.classList.add('task-detail-fullscreen');
  panel.scrollTop = 0;

  const backBtn = $('idc-back-btn');
  if (backBtn) backBtn.onclick = () => closeTaskDetailFullscreen();
  const emptyBackBtn = $('idc-empty-back-btn');
  if (emptyBackBtn) emptyBackBtn.onclick = () => closeTaskDetailFullscreen();
}

function closeTaskDetailFullscreen() {
  const panel = $('inbox-detail-panel');
  if (!panel || !panel.classList.contains('task-detail-fullscreen')) return;

  panel.classList.remove('task-detail-fullscreen');
  const inboxSplit = document.querySelector('.inbox-split');
  if (inboxSplit && panel.parentElement !== inboxSplit) {
    inboxSplit.appendChild(panel);
  }

  // Refresh calendar or activity views when returning
  if (currentAppPage === 'calendar') {
    renderCalendarGrid();
    renderCalendarSelectedDay();
  } else if (currentAppPage === 'activity') {
    loadRecentActivityFeed();
  }
}

async function refreshAfterTaskAction() {
  if (currentProfile?.role === 'boss') {
    await loadTasks();
  } else {
    await loadEmployeeData();
  }
  renderCalendarGrid();
  renderCalendarSelectedDay();
  loadRecentActivityFeed();
}

async function openTaskDetail(taskId, options = {}) {
  currentDetailTaskId = taskId;
  currentDetailOptions = options;
  inlineDetailTaskId = taskId;

  const isMobile = window.innerWidth <= 900;
  const panel = $('inbox-detail-panel');
  if (!panel) return;
  const isBoss = currentProfile?.role === 'boss';

  // 1. Fetch task from cache or database fallback
  let t = allTasksCache.find(x => x.id === taskId);
  if (!t) {
    $('idc-empty')?.classList.add('hidden');
    $('idc-content')?.classList.remove('hidden');
    $('idc-title').textContent = 'Loading task...';

    const { data, error } = await sb
      .from('tasks')
      .select('*, employee:profiles!tasks_assigned_to_fkey(full_name)')
      .eq('id', taskId)
      .single();

    if (error || !data) {
      const emptyText = $('idc-empty-text');
      if (emptyText) emptyText.textContent = 'This task is no longer available or you do not have permission to view it.';
      $('idc-empty-back-wrap')?.classList.remove('hidden');
      $('idc-empty')?.classList.remove('hidden');
      $('idc-content')?.classList.add('hidden');
      if (isMobile && options.source && options.source !== 'inbox') {
        openFullscreenDetailPanel();
      }
      return;
    }
    t = data;
  }

  // 2. Display mode: mobile full-screen view vs desktop Work Inbox panel
  if (isMobile) {
    if (options.source && options.source !== 'inbox') {
      openFullscreenDetailPanel();
    } else {
      document.querySelector('.inbox-split')?.classList.add('detail-active');
      const backBtn = $('idc-back-btn');
      if (backBtn) {
        backBtn.onclick = () => document.querySelector('.inbox-split')?.classList.remove('detail-active');
      }
    }
  } else {
    if (isBoss) {
      inboxScopeSide = 'everyone';
      document.querySelectorAll('[data-scope-side]').forEach(b => b.classList.toggle('active', b.dataset.scopeSide === 'everyone'));
      await renderWorkInbox();
    }
    showPage('inbox');
  }

  // 3. Populate task details
  $('idc-empty-back-wrap')?.classList.add('hidden');
  $('idc-empty')?.classList.add('hidden');
  $('idc-content')?.classList.remove('hidden');

  const meta = statusMeta(t);
  const isMine = t.assigned_to === currentUser?.id;
  const dl = daysLeftInfo(t);
  const counts = ticketCommentCounts[t.id] || { comments: 0, files: 0 };

  await getBossId(); // ensures cachedBossName is populated

  $('idc-wo').textContent = getWoNumber(t);
  $('idc-status-badge').innerHTML = `${meta.icon} ${meta.label}`;
  $('idc-status-badge').className = 'stamp ' + meta.cls;
  $('idc-title').textContent = t.title;
  $('idc-date').textContent = `📅 ${formatDate(t.deadline)}`;
  $('idc-days-left').textContent = dl ? `⏱ ${dl.text}` : '';
  $('idc-assigned-by').textContent = cachedBossName || 'Boss';
  $('idc-assigned-to').textContent = t.employee?.full_name || (isMine ? currentProfile.full_name : '—');
  $('idc-description').textContent = t.description || '—';

  const completedBox = $('idc-completed-box');
  const completedAtEl = $('idc-completed-at');
  if (completedBox && completedAtEl) {
    if (t.status === 'complete' && t.completed_at) {
      completedBox.classList.remove('hidden');
      completedAtEl.textContent = formatDateTime(t.completed_at);
    } else {
      completedBox.classList.add('hidden');
      completedAtEl.textContent = '';
    }
  }

  $('idc-files-count').textContent = `📎 ${counts.files} File${counts.files === 1 ? '' : 's'}`;
  $('idc-comments-count').textContent = `💬 ${counts.comments} Comment${counts.comments === 1 ? '' : 's'}`;

  // 4. Role action buttons (Employee and Boss)
  let actionsHtml = '';
  if (isMine) {
    if (t.status === 'assigned') {
      actionsHtml = `
        <button type="button" class="btn-primary" id="idc-accept-btn">✅ Accept</button>
        <button type="button" class="btn-secondary-small" id="idc-reassign-btn">Not related to me</button>`;
    } else if (t.status === 'accepted') {
      actionsHtml = `<button type="button" class="btn-primary" id="idc-start-btn">▶️ Start work</button>`;
    } else if (t.status === 'in_progress') {
      actionsHtml = `<button type="button" class="btn-primary" id="idc-complete-btn">✔️ Mark complete</button>`;
    }
  } else if (isBoss) {
    actionsHtml = `
      <button type="button" class="btn-secondary" id="idc-boss-reassign-btn">🔄 Reassign</button>
      <button type="button" class="btn-danger-text action-btn" id="idc-boss-delete-btn" style="border:1px solid rgba(239,68,68,0.25);padding:8px 14px;border-radius:8px;">🗑️ Delete task</button>
    `;
  }
  $('idc-actions').innerHTML = actionsHtml;

  const acceptBtn = $('idc-accept-btn');
  if (acceptBtn) acceptBtn.addEventListener('click', async () => {
    acceptBtn.disabled = true; acceptBtn.textContent = 'Accepting...';
    const { error } = await sb.from('tasks').update({ status: 'accepted', accepted_at: new Date().toISOString() }).eq('id', taskId).eq('assigned_to', currentUser.id);
    if (error) { alert('Could not update task: ' + error.message); acceptBtn.disabled = false; acceptBtn.textContent = '✅ Accept'; return; }
    await sb.from('task_events').insert({ task_id: taskId, event_type: 'accepted', actor: currentUser.id });
    await notifyBoss('task_accepted', 'Task accepted', `${currentProfile.full_name} accepted the task: "${t.title}"`, taskId);
    await refreshAfterTaskAction();
    await openTaskDetail(taskId, options);
  });

  const startBtn = $('idc-start-btn');
  if (startBtn) startBtn.addEventListener('click', async () => {
    startBtn.disabled = true; startBtn.textContent = 'Starting...';
    const { error } = await sb.from('tasks').update({ status: 'in_progress', started_at: new Date().toISOString() }).eq('id', taskId).eq('assigned_to', currentUser.id);
    if (error) { alert('Could not update task: ' + error.message); startBtn.disabled = false; startBtn.textContent = '▶️ Start work'; return; }
    await sb.from('task_events').insert({ task_id: taskId, event_type: 'started', actor: currentUser.id });
    await notifyBoss('task_started', 'Work started', `${currentProfile.full_name} started work on: "${t.title}"`, taskId);
    await refreshAfterTaskAction();
    await openTaskDetail(taskId, options);
  });

  const completeBtn = $('idc-complete-btn');
  if (completeBtn) completeBtn.addEventListener('click', async () => {
    completeBtn.disabled = true; completeBtn.textContent = 'Saving...';
    const { error } = await sb.from('tasks').update({ status: 'complete', completed_at: new Date().toISOString() }).eq('id', taskId).eq('assigned_to', currentUser.id);
    if (error) { alert('Could not update task: ' + error.message); completeBtn.disabled = false; completeBtn.textContent = '✔️ Mark complete'; return; }
    await sb.from('task_events').insert({ task_id: taskId, event_type: 'completed', actor: currentUser.id });
    await notifyBoss('task_completed', 'Task completed', `${currentProfile.full_name} completed: "${t.title}"`, taskId);
    await refreshAfterTaskAction();
    await openTaskDetail(taskId, options);
  });

  $('idc-reassign-btn')?.addEventListener('click', () => openReassignModal(taskId));
  $('idc-boss-reassign-btn')?.addEventListener('click', () => openReassignModal(taskId));

  const deleteBtn = $('idc-boss-delete-btn');
  if (deleteBtn) deleteBtn.addEventListener('click', async () => {
    const ok = confirm(`Delete "${t.title}"? This permanently removes the task and its history. This cannot be undone.`);
    if (!ok) return;
    deleteBtn.disabled = true;
    const { error } = await sb.from('tasks').delete().eq('id', taskId);
    if (error) { alert('Could not delete task: ' + error.message); deleteBtn.disabled = false; return; }
    await refreshAfterTaskAction();
    if (panel.classList.contains('task-detail-fullscreen')) {
      closeTaskDetailFullscreen();
    } else {
      $('idc-content').classList.add('hidden');
      const emptyText = $('idc-empty-text');
      if (emptyText) emptyText.textContent = 'Task has been deleted.';
      $('idc-empty').classList.remove('hidden');
    }
  });

  $('idc-history-btn').onclick = () => openHistoryModal(taskId, t.title);

  // 5. Comments and History load automatically
  await loadComments(taskId, 'idc-comments-list');
  await loadHistoryInto(taskId, 'idc-history-list');
}

$('idc-comment-file').addEventListener('change', () => {
  const file = $('idc-comment-file').files[0];
  if (file && !classifyFile(file)) {
    $('idc-comment-msg').textContent = 'Only images or PDF files are supported.';
    $('idc-comment-msg').className = 'msg err';
    $('idc-comment-file').value = '';
  }
});

$('idc-comment-send').addEventListener('click', async () => {
  const msg = $('idc-comment-msg');
  msg.textContent = '';
  msg.className = 'msg';

  const message = $('idc-comment-message').value.trim();
  const file = window.idcPendingCommentFile || $('idc-comment-file').files[0];
  if (!message && !file) {
    msg.textContent = 'Write something or attach a file first.';
    msg.className = 'msg err';
    return;
  }
  if (!inlineDetailTaskId) return;

  const sendBtn = $('idc-comment-send');
  sendBtn.disabled = true;
  sendBtn.textContent = 'Sending...';

  let attachment = null;
  try {
    if (file) attachment = await uploadFileToStorage(file, `task-comments/${inlineDetailTaskId}`);
  } catch (err) {
    msg.textContent = err.message;
    msg.className = 'msg err';
    sendBtn.disabled = false;
    sendBtn.textContent = 'Send';
    return;
  }

  const { error } = await sb.from('task_comments').insert({
    task_id: inlineDetailTaskId,
    author: currentUser.id,
    message: message || null,
    attachment_url: attachment?.url || null,
    attachment_name: attachment?.name || null,
    attachment_type: attachment?.type || null,
    attachment_size: attachment?.size || 0
  });

  sendBtn.disabled = false;
  sendBtn.textContent = 'Send';

  if (error) {
    msg.textContent = error.message;
    msg.className = 'msg err';
    return;
  }

  $('idc-comment-message').value = '';
  $('idc-comment-file').value = '';
  window.idcPendingCommentFile = null;
  await loadComments(inlineDetailTaskId, 'idc-comments-list');

  const t = allTasksCache.find(x => x.id === inlineDetailTaskId);
  if (t) {
    const recipient = currentProfile.role === 'boss' ? t.assigned_to : await getBossId();
    if (recipient && recipient !== currentUser.id) {
      await createNotification(recipient, 'comment', `${currentProfile.full_name} commented`, t.title, t.id);
    }
  }
});


function openReassignModal(taskId) {
  const select = $('reassign-employee');
  select.innerHTML = '';
  const isBoss = currentProfile?.role === 'boss';
  const task = allTasksCache.find(x => x.id === taskId);
  const currentAssigned = task ? task.assigned_to : (isBoss ? null : currentUser.id);

  const empList = (employeesCache && employeesCache.length > 0) ? employeesCache : employeeDirectoryCache;
  (empList || [])
    .filter(e => e.id !== currentAssigned)
    .forEach(e => {
      select.innerHTML += `<option value="${e.id}">${escapeHtml(e.full_name)}</option>`;
    });

  if (select.options.length === 0) {
    select.innerHTML = '<option value="">No other employees yet</option>';
  }

  $('reassign-msg').textContent = '';
  $('reassign-form').dataset.taskId = taskId;
  $('reassign-modal').classList.remove('hidden');
}

$('reassign-cancel').addEventListener('click', () => $('reassign-modal').classList.add('hidden'));

$('reassign-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('reassign-msg');
  const taskId = e.target.dataset.taskId;
  const newAssignee = $('reassign-employee').value;

  if (!newAssignee) {
    msg.textContent = 'No one to reassign to yet — ask your boss to add another employee.';
    msg.className = 'msg err';
    return;
  }

  const isBoss = currentProfile?.role === 'boss';
  const taskBefore = allTasksCache.find(x => x.id === taskId);
  const fromEmp = taskBefore ? taskBefore.assigned_to : currentUser.id;

  let query = sb.from('tasks').update({ assigned_to: newAssignee }).eq('id', taskId);
  if (!isBoss) {
    query = query.eq('assigned_to', currentUser.id);
  }

  const { error } = await query;

  if (error) {
    msg.textContent = error.message;
    msg.className = 'msg err';
    return;
  }

  await sb.from('task_events').insert({
    task_id: taskId,
    event_type: 'reassigned',
    from_employee: fromEmp,
    to_employee: newAssignee,
    actor: currentUser.id
  });

  // Reassign notifications
  const actorName = currentProfile?.full_name || 'Someone';
  const taskTitle = taskBefore?.title || 'Task';
  const findEmpName = (id) => {
    if (!id) return 'an employee';
    if (currentUser && id === currentUser.id) return currentProfile?.full_name || 'You';
    if (cachedBossId && id === cachedBossId) return cachedBossName || 'Boss';
    if (taskBefore && taskBefore.assigned_to === id && taskBefore.employee?.full_name) {
      return taskBefore.employee.full_name;
    }
    const list = (employeesCache && employeesCache.length > 0) ? employeesCache : (employeeDirectoryCache || []);
    const match = list.find(e => e.id === id);
    if (match) return match.full_name;
    return 'an employee';
  };
  const oldEmpName = findEmpName(fromEmp);
  const newEmpName = findEmpName(newAssignee);

  // 1. Notify the new assignee (never notify the person who performed the action)
  if (newAssignee && newAssignee !== currentUser.id) {
    await createNotification(
      newAssignee,
      'task_reassigned',
      'Task reassigned to you',
      `${actorName} reassigned '${taskTitle}' to you`,
      taskId
    );
  }

  // 2. Notify the Boss (if the Boss is not the one who performed the action)
  const bossId = await getBossId();
  if (bossId && bossId !== currentUser.id) {
    await createNotification(
      bossId,
      'task_reassigned',
      'Task reassigned',
      `${actorName} reassigned '${taskTitle}' from ${oldEmpName} to ${newEmpName}`,
      taskId
    );
  }

  $('reassign-modal').classList.add('hidden');
  await refreshAfterTaskAction();
  if (currentDetailTaskId === taskId) {
    await openTaskDetail(taskId, currentDetailOptions || {});
  }
});

// =========================================================
// Change password (both roles)
// =========================================================
function resetPasswordForm() {
  $('change-pw-form')?.reset();
  ['current-password', 'new-password', 'confirm-new-password'].forEach(id => {
    const input = $(id);
    if (input) input.type = 'password';
  });
  document.querySelectorAll('#change-pw-form .pw-toggle-btn').forEach(btn => {
    btn.textContent = '👁️';
  });
  const msg = $('pw-msg');
  if (msg) {
    msg.textContent = '';
    msg.className = 'msg';
  }
}

function openChangePasswordModal() {
  resetPasswordForm();
  const hiddenUser = $('pw-username-hidden');
  if (hiddenUser && currentUser?.email) {
    hiddenUser.value = currentUser.email;
  }
  const modal = $('change-pw-modal');
  if (modal) modal.classList.remove('hidden');
}

// Wire password visibility toggles
document.querySelectorAll('#change-pw-form .pw-toggle-btn').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    const targetId = btn.dataset.target;
    const input = $(targetId);
    if (!input) return;
    const isPw = input.type === 'password';
    input.type = isPw ? 'text' : 'password';
    btn.textContent = isPw ? '🙈' : '👁️';
  });
});

$('change-pw-btn')?.addEventListener('click', openChangePasswordModal);
$('pw-cancel')?.addEventListener('click', () => {
  resetPasswordForm();
  $('change-pw-modal')?.classList.add('hidden');
});

$('change-pw-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('pw-msg');
  msg.textContent = '';
  msg.className = 'msg';

  const currentPassword = $('current-password').value;
  const newPassword = $('new-password').value;
  const confirmPassword = $('confirm-new-password').value;

  // Validation
  if (!currentPassword || !newPassword || !confirmPassword) {
    msg.textContent = 'All fields are required.';
    msg.className = 'msg err';
    return;
  }
  if (newPassword.length < 8) {
    msg.textContent = 'New password must be at least 8 characters.';
    msg.className = 'msg err';
    return;
  }
  if (newPassword === currentPassword) {
    msg.textContent = 'New password must be different from current password.';
    msg.className = 'msg err';
    return;
  }
  if (confirmPassword !== newPassword) {
    msg.textContent = 'New passwords do not match.';
    msg.className = 'msg err';
    return;
  }

  const submitBtn = $('pw-submit-btn');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Verifying...';

  try {
    // Step 1: Verify current password via secondary client (sbAdmin)
    const { error: verifyError } = await sbAdmin.auth.signInWithPassword({
      email: currentUser.email,
      password: currentPassword
    });

    if (verifyError) {
      const errMsg = (verifyError.message || '').toLowerCase();
      if (errMsg.includes('invalid login credentials') || errMsg.includes('invalid credentials')) {
        msg.textContent = 'Current password is incorrect.';
      } else if (errMsg.includes('rate limit') || errMsg.includes('too many requests')) {
        msg.textContent = 'Too many attempts. Please wait a moment and try again.';
      } else if (errMsg.includes('network') || errMsg.includes('failed to fetch')) {
        msg.textContent = 'Network error. Please check your connection and try again.';
      } else {
        msg.textContent = verifyError.message || 'Current password verification failed.';
      }
      msg.className = 'msg err';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Update password';
      return;
    }

    // Step 2: Update password on main client
    submitBtn.textContent = 'Updating...';
    const { error: updateError } = await sb.auth.updateUser({ password: newPassword });

    // Sign out temporary session on sbAdmin
    try {
      await sbAdmin.auth.signOut();
    } catch (err) {
      console.warn('sbAdmin signOut error:', err);
    }

    if (updateError) {
      msg.textContent = updateError.message || 'Could not update password.';
      msg.className = 'msg err';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Update password';
      return;
    }

    // Success!
    msg.textContent = 'Password updated successfully.';
    msg.className = 'msg ok';

    setTimeout(() => {
      resetPasswordForm();
      $('change-pw-modal')?.classList.add('hidden');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Update password';

      // Show toast
      const toast = document.createElement('div');
      toast.textContent = 'Password changed successfully';
      toast.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:rgba(16,185,129,0.95);color:#fff;padding:10px 20px;border-radius:24px;font-size:14px;font-weight:600;z-index:99999;box-shadow:0 4px 16px rgba(0,0,0,0.3);pointer-events:none;';
      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 2500);
    }, 800);

  } catch (err) {
    msg.textContent = err.message || 'An unexpected error occurred.';
    msg.className = 'msg err';
    submitBtn.disabled = false;
    submitBtn.textContent = 'Update password';
  }
});

$('history-close').addEventListener('click', () => $('history-modal').classList.add('hidden'));

async function openHistoryModal(taskId, taskTitle) {
  $('history-title').textContent = `History — ${taskTitle}`;
  $('history-modal').classList.remove('hidden');
  await loadHistoryInto(taskId, 'history-list');
}

async function loadHistoryInto(taskId, listId) {
  const list = $(listId);
  if (!list) return;
  list.innerHTML = '<p style="color:#5B6472;font-style:italic;">Loading...</p>';

  const { data, error } = await sb
    .from('task_events')
    .select(`
      *,
      from_profile:profiles!task_events_from_employee_fkey(full_name),
      to_profile:profiles!task_events_to_employee_fkey(full_name),
      actor_profile:profiles!task_events_actor_fkey(full_name)
    `)
    .eq('task_id', taskId)
    .order('created_at', { ascending: true });

  if (error) {
    list.innerHTML = `<p style="color:var(--red);">Could not load history: ${escapeHtml(error.message)}</p>`;
    return;
  }

  if (!data || data.length === 0) {
    list.innerHTML = '<p style="color:#5B6472;font-style:italic;">No history recorded for this task.</p>';
    return;
  }

  list.innerHTML = data.map(ev => {
    const when = new Date(ev.created_at).toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
    });
    let line;
    if (ev.event_type === 'assigned') {
      line = `Assigned to <strong>${escapeHtml(ev.to_profile?.full_name || '—')}</strong> by ${escapeHtml(ev.actor_profile?.full_name || '—')}`;
    } else if (ev.event_type === 'reassigned') {
      line = `Reassigned from <strong>${escapeHtml(ev.from_profile?.full_name || '—')}</strong> to <strong>${escapeHtml(ev.to_profile?.full_name || '—')}</strong>`;
    } else if (ev.event_type === 'accepted') {
      line = `Accepted by <strong>${escapeHtml(ev.actor_profile?.full_name || '—')}</strong>`;
    } else if (ev.event_type === 'started') {
      line = `Work started by <strong>${escapeHtml(ev.actor_profile?.full_name || '—')}</strong>`;
    } else if (ev.event_type === 'completed') {
      line = `Marked complete by <strong>${escapeHtml(ev.actor_profile?.full_name || '—')}</strong>`;
    } else {
      line = escapeHtml(ev.event_type);
    }
    return `
      <div class="history-entry">
        <span class="h-type">${ev.event_type}</span>
        ${line}
        <div class="h-time">${when}</div>
      </div>
    `;
  }).join('');
}

// =========================================================
// Employee ID card helpers + profile drawer
// =========================================================
function getInitials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  const initials = parts.length === 1
    ? parts[0].slice(0, 2)
    : parts[0][0] + parts[parts.length - 1][0];
  return initials.toUpperCase();
}

function getAvatarColorClass(name) {
  if (!name) return 'chip-0';
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return 'chip-' + (Math.abs(hash) % 5);
}

function employeeCode(emp) {
  // employee_seq comes from a Postgres identity column (see setup SQL) so codes stay stable.
  const seq = emp.employee_seq;
  const n = (seq !== null && seq !== undefined) ? (1000 + Number(seq)) : (1000 + Math.abs(hashId(emp.id)) % 9000);
  return `EMP-${n}`;
}
function hashId(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) { h = (h * 31 + str.charCodeAt(i)) | 0; }
  return h;
}

// subtle 3D tilt-on-hover for the ID cards (disabled on touch devices)
function attachCardTilt(card) {
  // If touch device or no hover pointer, skip 3D tilt
  if (window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches) {
    return;
  }
  if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
    return;
  }

  const maxTilt = 8;
  card.addEventListener('mousemove', (e) => {
    const rect = card.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rotY = (px - 0.5) * maxTilt * 2;
    const rotX = (0.5 - py) * maxTilt * 2;
    card.style.transform = `perspective(800px) rotateX(${rotX}deg) rotateY(${rotY}deg) scale(1.02)`;
  });
  card.addEventListener('mouseleave', () => {
    card.style.transform = 'perspective(800px) rotateX(0) rotateY(0) scale(1)';
  });
}

let drawerEmpId = null;

function openEmployeeDrawer(emp) {
  drawerEmpId = emp.id;

  $('drawer-avatar').textContent = getInitials(emp.full_name);
  $('drawer-name').textContent = emp.full_name;
  $('drawer-designation').textContent = emp.designation || 'No designation set';
  $('drawer-id').textContent = employeeCode(emp);
  $('drawer-department').textContent = emp.department || '—';
  $('drawer-email').textContent = emp.email || '—';
  $('drawer-mobile').textContent = emp.mobile || '—';
  if ($('drawer-village')) $('drawer-village').textContent = emp.village || '—';
  if ($('drawer-block')) $('drawer-block').textContent = emp.block || '—';
  $('drawer-attendance-input').value = (emp.attendance_pct ?? '');
  $('drawer-attendance-msg').textContent = '';

  const myTasks = allTasksCache.filter(t => t.assigned_to === emp.id);
  const completed = myTasks.filter(t => t.status === 'complete').length;
  const pending = myTasks.filter(t => t.status !== 'complete').length;
  const productivity = myTasks.length ? Math.round((completed / myTasks.length) * 100) : 0;

  $('drawer-completed').textContent = completed;
  $('drawer-pending').textContent = pending;
  $('drawer-productivity').textContent = `${productivity}%`;

  $('profile-drawer-backdrop').classList.remove('hidden');

  // Push state for mobile browser Back button support (without changing URL)
  try {
    history.pushState({ modal: 'profile-drawer' }, '');
  } catch (e) {}
}

function closeEmployeeDrawer() {
  const backdrop = $('profile-drawer-backdrop');
  if (backdrop && !backdrop.classList.contains('hidden')) {
    backdrop.classList.add('hidden');
    $('profile-drawer')?.classList.remove('open');
  }
}

$('drawer-close')?.addEventListener('click', closeEmployeeDrawer);
$('profile-drawer-backdrop')?.addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeEmployeeDrawer();
});

// Touch swipe-to-right gesture to close drawer on mobile
(function initDrawerSwipe() {
  const drawer = $('profile-drawer');
  if (!drawer) return;
  let startX = 0;
  let startY = 0;
  let isSwiping = false;

  drawer.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    isSwiping = true;
  }, { passive: true });

  drawer.addEventListener('touchmove', (e) => {
    if (!isSwiping || e.touches.length !== 1) return;
    const currentX = e.touches[0].clientX;
    const currentY = e.touches[0].clientY;
    const diffX = currentX - startX;
    const diffY = Math.abs(currentY - startY);

    // If swiped right by more than 60px and horizontal movement is dominant
    if (diffX > 60 && diffX > diffY) {
      isSwiping = false;
      closeEmployeeDrawer();
    }
  }, { passive: true });

  drawer.addEventListener('touchend', () => {
    isSwiping = false;
  }, { passive: true });
})();

$('drawer-attendance-save').addEventListener('click', async () => {
  const msg = $('drawer-attendance-msg');
  const val = $('drawer-attendance-input').value;
  const attendance_pct = val === '' ? null : Math.max(0, Math.min(100, Number(val)));

  msg.textContent = 'Saving...';
  msg.className = 'msg';

  const { error } = await sb
    .from('profiles')
    .update({ attendance_pct })
    .eq('id', drawerEmpId);

  if (error) {
    msg.textContent = error.message;
    msg.className = 'msg err';
    return;
  }
  msg.textContent = 'Saved.';
  msg.className = 'msg ok';
  const emp = employeesCache.find(e => e.id === drawerEmpId);
  if (emp) emp.attendance_pct = attendance_pct;
});

// =========================================================
// helpers
// =========================================================
function isPast(dateStr) {
  const d = new Date(dateStr + 'T23:59:59');
  return d.getTime() < Date.now();
}

// =========================================================
// TASK FLOW — Assigned -> Accepted -> In Progress -> Complete
// Single source of truth for how a task's status displays everywhere
// (badges, tickets, history, analytics) so nothing drifts out of sync.
// =========================================================
function statusMeta(t) {
  if (t.status === 'complete') return { cls: 'complete', label: 'Complete', icon: '✅' };
  if (isPast(t.deadline)) return { cls: 'overdue', label: 'Overdue', icon: '⚠️' };
  if (t.status === 'in_progress') return { cls: 'in-progress', label: 'In Progress', icon: '🟡' };
  if (t.status === 'accepted') return { cls: 'accepted', label: 'Accepted', icon: '🔵' };
  return { cls: 'assigned', label: 'New', icon: '🔴' };
}
function isOverdue(t) {
  return t.status !== 'complete' && isPast(t.deadline);
}
function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
function formatDateTime(dateStr) {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// =========================================================
// date helpers (used by recurring tasks) — all in LOCAL time,
// deliberately avoiding toISOString()/new Date(str) for date-only
// values so nothing shifts by a day across timezones.
// =========================================================
function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function parseDateStr(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}
function nextOccurrence(freq, current, daysOfWeek, dayOfMonth) {
  if (freq === 'daily') return addDays(current, 1);

  if (freq === 'weekly') {
    const wanted = (daysOfWeek && daysOfWeek.length) ? daysOfWeek : [current.getDay()];
    let d = addDays(current, 1);
    for (let i = 0; i < 8; i++) {
      if (wanted.includes(d.getDay())) return d;
      d = addDays(d, 1);
    }
    return addDays(current, 7); // fallback, shouldn't normally hit this
  }

  if (freq === 'monthly') {
    const day = dayOfMonth || current.getDate();
    let d = new Date(current.getFullYear(), current.getMonth() + 1, 1);
    const lastDayOfThatMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, lastDayOfThatMonth));
    return d;
  }

  return addDays(current, 1);
}

// =========================================================
// RECURRING TASKS
// =========================================================
async function generateRecurringTasks() {
  const { data: templates, error } = await sb
    .from('recurring_tasks')
    .select('*')
    .eq('active', true);

  // if the table doesn't exist yet (migration not run), just skip quietly —
  // the rest of the dashboard should still work fine without it.
  if (error || !templates || templates.length === 0) return;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (const tmpl of templates) {
    if (!tmpl.assigned_to) continue; // employee was removed — nothing to assign to, skip

    let next = parseDateStr(tmpl.next_run_date);
    let created = false;
    let safety = 0;

    while (next.getTime() <= today.getTime() && safety < 60) {
      const { data: inserted, error: insertErr } = await sb.from('tasks').insert({
        title: tmpl.title,
        description: tmpl.description,
        assigned_to: tmpl.assigned_to,
        deadline: toDateStr(next),
        created_by: tmpl.created_by,
        status: 'assigned'
      }).select().single();

      if (!insertErr && inserted) {
        await createNotification(tmpl.assigned_to, 'task_assigned', 'New task assigned', `Boss assigned you a task: "${tmpl.title}"`, inserted.id);
        await sb.from('task_events').insert({
          task_id: inserted.id,
          event_type: 'assigned',
          from_employee: null,
          to_employee: tmpl.assigned_to,
          actor: tmpl.created_by
        });
      }

      next = nextOccurrence(tmpl.frequency, next, tmpl.days_of_week, tmpl.day_of_month);
      created = true;
      safety++;
    }

    if (created) {
      await sb.from('recurring_tasks').update({ next_run_date: toDateStr(next) }).eq('id', tmpl.id);
    }
  }
}

let recurringTasksCache = [];

async function loadRecurringTasks() {
  const list = $('recurring-list');
  const tag = $('recurring-count-tag');
  if (!list) return;

  const { data, error } = await sb
    .from('recurring_tasks')
    .select('*, employee:profiles!recurring_tasks_assigned_to_fkey(full_name)')
    .order('created_at', { ascending: false });

  if (error) {
    list.innerHTML = `<p class="recurring-empty">Recurring tasks aren't set up yet — run supabase-migration-v2.sql in Supabase to enable this.</p>`;
    tag.textContent = '0';
    return;
  }

  recurringTasksCache = data || [];
  tag.textContent = recurringTasksCache.length;

  if (recurringTasksCache.length === 0) {
    list.innerHTML = '<p class="recurring-empty">No recurring tasks yet — pick "Repeat" when assigning a task above.</p>';
    return;
  }

  const freqLabel = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };

  list.innerHTML = '';
  recurringTasksCache.forEach(r => {
    const row = document.createElement('div');
    row.className = 'recurring-row' + (r.active ? '' : ' paused');
    row.innerHTML = `
      <div class="rr-info">
        <div class="rr-title">${escapeHtml(r.title)}</div>
        <div class="rr-meta">${freqLabel[r.frequency] || r.frequency} · ${r.assigned_to ? escapeHtml(r.employee?.full_name || 'Unknown') : '⚠ employee removed'} · next: ${formatDate(r.next_run_date)}${r.active ? '' : ' · PAUSED'}</div>
      </div>
      <div class="rr-actions">
        <button class="btn-secondary-small" data-toggle-recur="${r.id}" data-active="${r.active}">${r.active ? 'Pause' : 'Resume'}</button>
        <button class="btn-secondary-small" data-delete-recur="${r.id}" data-recur-title="${escapeHtml(r.title)}">Delete</button>
      </div>
    `;
    list.appendChild(row);
  });

  list.querySelectorAll('button[data-toggle-recur]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const nowActive = btn.dataset.active === 'true';
      btn.disabled = true;
      const { error } = await sb.from('recurring_tasks').update({ active: !nowActive }).eq('id', btn.dataset.toggleRecur);
      if (error) { alert('Could not update: ' + error.message); btn.disabled = false; return; }
      await loadRecurringTasks();
    });
  });

  list.querySelectorAll('button[data-delete-recur]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ok = confirm(`Stop "${btn.dataset.recurTitle}" from repeating? Tasks already created stay as they are — only future occurrences stop.`);
      if (!ok) return;
      btn.disabled = true;
      const { error } = await sb.from('recurring_tasks').delete().eq('id', btn.dataset.deleteRecur);
      if (error) { alert('Could not delete: ' + error.message); btn.disabled = false; return; }
      await loadRecurringTasks();
    });
  });
}

// =========================================================
// EMPLOYEE OF THE MONTH — shared banner (both dashboards)
// =========================================================
function renderEmployeeOfMonth() {
  const body = $('eom-body');
  if (!body) return;

  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();

  const counts = {}; // employee id -> { name, count }
  allTasksCache.forEach(t => {
    if (t.status !== 'complete' || !t.completed_at || !t.assigned_to) return;
    const d = new Date(t.completed_at);
    if (d.getFullYear() !== y || d.getMonth() !== m) return;
    const name = t.employee?.full_name || 'Someone';
    if (!counts[t.assigned_to]) counts[t.assigned_to] = { name, count: 0 };
    counts[t.assigned_to].count++;
  });

  const ranked = Object.values(counts).sort((a, b) => b.count - a.count);

  if (ranked.length === 0) {
    body.innerHTML = `No completions yet this month — be the first!`;
    return;
  }

  const winner = ranked[0];
  const monthName = now.toLocaleDateString(undefined, { month: 'long' });
  const isTie = ranked.length > 1 && ranked[1].count === winner.count;

  body.innerHTML = `
    ${escapeHtml(winner.name)}${isTie ? ' (tied)' : ''}
    <span class="eom-sub">${winner.count} task${winner.count === 1 ? '' : 's'} completed in ${monthName}</span>
  `;
}

// =========================================================
// ANALYTICS (boss dashboard)
// =========================================================
let analyticsCharts = {};

function renderAnalytics() {
  if (!$('an-total')) return; // panel only exists on the boss dashboard

  const now = Date.now();
  const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
  const recentTasks = allTasksCache.filter(t => new Date(t.created_at).getTime() >= thirtyDaysAgo);

  const total = recentTasks.length;
  const completed = recentTasks.filter(t => t.status === 'complete');
  const overdueNow = allTasksCache.filter(t => isOverdue(t)).length;
  const completionRate = total ? Math.round((completed.length / total) * 100) : 0;

  let avgTurnaround = '—';
  const turnaroundDays = completed
    .filter(t => t.completed_at && t.created_at)
    .map(t => (new Date(t.completed_at) - new Date(t.created_at)) / (1000 * 60 * 60 * 24));
  if (turnaroundDays.length) {
    avgTurnaround = (turnaroundDays.reduce((a, b) => a + b, 0) / turnaroundDays.length).toFixed(1);
  }

  $('an-total').textContent = total;
  $('an-completion-rate').textContent = `${completionRate}%`;
  $('an-overdue').textContent = overdueNow;
  $('an-avg-turnaround').textContent = avgTurnaround;

  if (typeof Chart === 'undefined') {
    console.warn('Chart.js did not load (check your internet connection / ad-blocker) — the stat numbers above still work, but the 3 charts below will stay empty.');
    ['chart-per-employee', 'chart-status', 'chart-trend'].forEach(id => {
      const canvas = $(id);
      if (canvas && canvas.parentElement) {
        canvas.parentElement.innerHTML = '<p style="color:#93A4BC;font-size:12.5px;font-style:italic;text-align:center;padding-top:30px;">Charts couldn\'t load — check your internet connection and refresh.</p>';
      }
    });
    return;
  }

  // ---- completed tasks per employee (all-time) ----
  const perEmployee = {};
  allTasksCache.forEach(t => {
    if (t.status !== 'complete') return;
    const name = t.employee?.full_name || 'Unassigned';
    perEmployee[name] = (perEmployee[name] || 0) + 1;
  });
  const empLabels = Object.keys(perEmployee);
  const empValues = Object.values(perEmployee);

  drawChart('chart-per-employee', 'bar', {
    labels: empLabels.length ? empLabels : ['No data yet'],
    datasets: [{
      data: empValues.length ? empValues : [0],
      backgroundColor: '#7C3AED',
      borderRadius: 6
    }]
  }, { plugins: { legend: { display: false } } });

  // ---- status breakdown (all tasks) ----
  const statusCounts = { New: 0, Accepted: 0, 'In Progress': 0, Overdue: 0, Complete: 0 };
  allTasksCache.forEach(t => {
    if (t.status === 'complete') { statusCounts.Complete++; return; }
    if (isPast(t.deadline)) { statusCounts.Overdue++; return; }
    if (t.status === 'in_progress') statusCounts['In Progress']++;
    else if (t.status === 'accepted') statusCounts.Accepted++;
    else statusCounts.New++;
  });

  drawChart('chart-status', 'doughnut', {
    labels: Object.keys(statusCounts),
    datasets: [{
      data: Object.values(statusCounts),
      backgroundColor: ['#DB2777', '#2563EB', '#C97F0A', '#B23A2E', '#3E7A5C']
    }]
  }, { plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } } });

  // ---- completions trend, last 14 days ----
  const dayLabels = [];
  const dayCounts = [];
  for (let i = 13; i >= 0; i--) {
    const day = addDays(new Date(), -i);
    day.setHours(0, 0, 0, 0);
    const next = addDays(day, 1);
    dayLabels.push(day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
    dayCounts.push(allTasksCache.filter(t =>
      t.status === 'complete' && t.completed_at &&
      new Date(t.completed_at) >= day && new Date(t.completed_at) < next
    ).length);
  }

  drawChart('chart-trend', 'line', {
    labels: dayLabels,
    datasets: [{
      data: dayCounts,
      borderColor: '#4361EE',
      backgroundColor: 'rgba(67,97,238,.15)',
      fill: true,
      tension: 0.35,
      pointRadius: 3
    }]
  }, { plugins: { legend: { display: false } } });
}

function drawChart(canvasId, type, data, extraOptions) {
  const canvas = $(canvasId);
  if (!canvas) return;

  if (analyticsCharts[canvasId]) {
    analyticsCharts[canvasId].destroy();
  }

  const isDark = document.body.classList.contains('app-theme');
  const gridColor = isDark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.06)';
  const tickColor = isDark ? '#93A4BC' : '#5B6472';

  analyticsCharts[canvasId] = new Chart(canvas, {
    type,
    data,
    options: Object.assign({
      responsive: true,
      maintainAspectRatio: false,
      scales: (type === 'doughnut') ? {} : {
        x: { grid: { color: gridColor }, ticks: { color: tickColor } },
        y: { grid: { color: gridColor }, ticks: { color: tickColor, precision: 0 }, beginAtZero: true }
      }
    }, extraOptions)
  });
}

// =========================================================
// DAILY MOTIVATION QUOTE (Hindi) — changes automatically each day
// =========================================================
const DAILY_QUOTES_HI = [
  { hi: "मेहनत का कोई विकल्प नहीं होता।", en: "There is no substitute for hard work." },
  { hi: "जो आज करना है, उसे कल पर मत टालो।", en: "Don't put off till tomorrow what you can do today." },
  { hi: "सफलता उन्हीं को मिलती है जो प्रयास करना नहीं छोड़ते।", en: "Success comes to those who never stop trying." },
  { hi: "कठिन परिश्रम ही सफलता की कुंजी है।", en: "Hard work is the key to success." },
  { hi: "छोटे-छोटे प्रयास ही बड़ी सफलता की नींव रखते हैं।", en: "Small efforts build the foundation of big success." },
  { hi: "अनुशासन ही आपको आपके लक्ष्य तक पहुँचाता है।", en: "Discipline is what takes you to your goal." },
  { hi: "हर दिन एक नया अवसर है खुद को बेहतर बनाने का।", en: "Every day is a new chance to become better." },
  { hi: "टीम वर्क से असंभव भी संभव हो जाता है।", en: "Teamwork makes the impossible possible." },
  { hi: "समय का सही उपयोग ही सबसे बड़ी सफलता है।", en: "Using time wisely is the greatest success." },
  { hi: "जो सीखना नहीं छोड़ता, वह हारना नहीं जानता।", en: "One who never stops learning never knows defeat." },
  { hi: "आत्मविश्वास ही आधी सफलता है।", en: "Self-confidence is half the success." },
  { hi: "आज का काम आज ही पूरा करें।", en: "Finish today's work today." },
  { hi: "एक कदम भी आगे बढ़ाना, न बढ़ने से बेहतर है।", en: "One step forward is better than no step at all." },
  { hi: "मुश्किलें ही हमें मजबूत बनाती हैं।", en: "Difficulties are what make us strong." },
  { hi: "जिम्मेदारी निभाना ही असली नेतृत्व है।", en: "Fulfilling responsibility is true leadership." },
  { hi: "बड़ा सोचो, मेहनत करो, सफलता खुद आएगी।", en: "Think big, work hard, success will follow." },
  { hi: "हर समस्या का समाधान धैर्य में छिपा है।", en: "Patience holds the solution to every problem." },
  { hi: "खुद पर भरोसा रखो, रास्ता खुद बन जाएगा।", en: "Trust yourself, the way will find itself." },
  { hi: "गुणवत्ता में समझौता कभी मत करो।", en: "Never compromise on quality." },
  { hi: "जो लक्ष्य के लिए मेहनत करता है, वही जीतता है।", en: "Whoever works hard for a goal, wins it." },
  { hi: "आज की छोटी कोशिश, कल की बड़ी कामयाबी है।", en: "Today's small effort is tomorrow's big achievement." },
  { hi: "काम में ईमानदारी सबसे बड़ा गुण है।", en: "Honesty in work is the greatest virtue." },
  { hi: "हार मत मानो, रास्ते खुद बनते जाएंगे।", en: "Don't give up, the paths will form on their own." },
  { hi: "सही दिशा में उठाया गया एक कदम, मंज़िल के करीब ले जाता है।", en: "One step in the right direction brings you closer to the goal." },
  { hi: "जो वक्त की कदर करता है, वक्त उसकी कदर करता है।", en: "Time values those who value time." },
  { hi: "प्रयास करने वालों की कभी हार नहीं होती।", en: "Those who keep trying never truly lose." },
  { hi: "काम को प्यार से करो, नतीजे खुद बेहतर होंगे।", en: "Do your work with love, the results will follow." },
  { hi: "हर सुबह एक नई शुरुआत का मौका देती है।", en: "Every morning offers a chance for a new beginning." },
  { hi: "योजना बनाओ, मेहनत करो, फिर सफलता का इंतज़ार मत करो — वह खुद आएगी।", en: "Plan, work hard, and don't wait for success — it will come on its own." },
  { hi: "आपकी मेहनत ही आपकी सबसे बड़ी पहचान है।", en: "Your hard work is your greatest identity." }
];

function renderDailyQuote() {
  const hiEl = $('daily-quote-hi');
  const enEl = $('daily-quote-en');
  if (!hiEl) return;

  const now = new Date();
  const startOfYear = new Date(now.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((now - startOfYear) / (1000 * 60 * 60 * 24));
  const quote = DAILY_QUOTES_HI[dayOfYear % DAILY_QUOTES_HI.length];

  hiEl.textContent = quote.hi;
  if (enEl) enEl.textContent = quote.en;
}

// =========================================================
// FILE UPLOAD HELPER, COMPRESSION & STORAGE LIMITS (Phase C)
// =========================================================
const MAX_PDF_BYTES = 5 * 1024 * 1024; // 5 MB max for PDFs
const EMPLOYEE_STORAGE_LIMIT_BYTES = 50 * 1024 * 1024; // 50 MB total limit per employee
const TOTAL_STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024; // 1 GB total bucket plan limit

function classifyFile(file) {
  if (!file) return null;
  const mime = file.type || '';
  const name = (file.name || '').toLowerCase();
  if (mime.startsWith('image/') || name.match(/\.(jpg|jpeg|png|webp|gif)$/)) return 'image';
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  return null;
}

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || isNaN(bytes)) return '0 B';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

// Compress an image File/Blob using Canvas (max ~1600px on long edge, JPEG quality ~0.7)
async function compressImage(file, maxDimension = 1600, quality = 0.7) {
  return new Promise((resolve) => {
    // If not an image or SVG/GIF (which we shouldn't rasterize to JPEG), return original
    if (!file.type.startsWith('image/') || file.type.includes('svg') || file.type.includes('gif')) {
      return resolve(file);
    }

    const reader = new FileReader();
    reader.onerror = () => resolve(file);
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => resolve(file);
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob((blob) => {
          if (!blob) return resolve(file);
          // If compressed is somehow larger than original, keep original
          if (blob.size >= file.size) return resolve(file);
          const newName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
          const compressedFile = new File([blob], newName, { type: 'image/jpeg', lastModified: Date.now() });
          resolve(compressedFile);
        }, 'image/jpeg', quality);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// Extracts the relative storage object path from a public Supabase URL
function getStoragePathFromUrl(fileUrl) {
  if (!fileUrl) return null;
  const marker = '/attachments/';
  const idx = fileUrl.indexOf(marker);
  if (idx !== -1) {
    return decodeURIComponent(fileUrl.substring(idx + marker.length));
  }
  return null;
}

async function uploadFileToStorage(rawFile, pathPrefix, options = {}) {
  const kind = classifyFile(rawFile);
  if (!kind) {
    throw new Error('Only image files (JPEG, PNG) or PDF documents are supported.');
  }

  let fileToUpload = rawFile;
  if (kind === 'image') {
    const maxDimension = options.maxDimension || 1600;
    const quality = typeof options.quality === 'number' ? options.quality : 0.7;
    fileToUpload = await compressImage(rawFile, maxDimension, quality);
  } else if (kind === 'pdf') {
    if (fileToUpload.size > MAX_PDF_BYTES) {
      throw new Error(`PDF is too large (${formatBytes(fileToUpload.size)}). Maximum allowed size is 5 MB.`);
    }
  }

  const safeName = fileToUpload.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
  const path = `${pathPrefix}/${crypto.randomUUID()}-${safeName}`;

  const { error: uploadError } = await sb.storage.from('attachments').upload(path, fileToUpload, {
    cacheControl: '3600',
    upsert: false
  });
  if (uploadError) throw uploadError;

  const { data: pub } = sb.storage.from('attachments').getPublicUrl(path);

  return {
    url: pub.publicUrl,
    name: fileToUpload.name,
    type: kind,
    path,
    size: fileToUpload.size
  };
}

// Native File Picker Controller (Camera / Gallery / Document Picker)
let activePickerCallback = null;

function openNativeFilePicker(callback) {
  activePickerCallback = callback;
  const modal = $('file-picker-modal');
  if (modal) modal.classList.remove('hidden');
}

function closeNativeFilePicker() {
  const modal = $('file-picker-modal');
  if (modal) modal.classList.add('hidden');
  activePickerCallback = null;
}

function dataUrlToBlob(dataUrl) {
  try {
    const parts = dataUrl.split(',');
    const mime = parts[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
    const bstr = atob(parts[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
  } catch (err) {
    console.error('dataUrlToBlob conversion failed:', err);
    return null;
  }
}

function triggerFallbackFileInput(accept, capture, cb) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept || '*/*';
  if (capture) {
    input.capture = capture;
  }
  input.style.display = 'none';
  document.body.appendChild(input);
  input.onchange = () => {
    if (input.files && input.files[0] && cb) {
      cb(input.files[0]);
    }
    input.remove();
  };
  input.click();
}

$('picker-opt-cancel')?.addEventListener('click', closeNativeFilePicker);

// 1. Camera Option
$('picker-opt-camera')?.addEventListener('click', async () => {
  const cb = activePickerCallback;
  closeNativeFilePicker();

  const Camera = isNativeApp() ? getCapacitorPlugin('Camera') : null;
  if (Camera && typeof Camera.getPhoto === 'function') {
    try {
      const photo = await Camera.getPhoto({
        quality: 80,
        allowEditing: false,
        resultType: 'dataUrl',
        source: 'CAMERA'
      });

      let blob = null;
      if (photo.dataUrl) {
        blob = dataUrlToBlob(photo.dataUrl);
      } else if (photo.webPath) {
        const response = await fetch(photo.webPath);
        blob = await response.blob();
      }

      if (blob) {
        const ext = photo.format || 'jpg';
        const file = new File([blob], `photo_${Date.now()}.${ext}`, { type: blob.type || `image/${ext}` });
        if (cb) cb(file);
      } else {
        throw new Error('No photo data received from camera');
      }
    } catch (e) {
      const msg = e?.message || String(e);
      if (msg.includes('User cancelled') || msg.includes('canceled') || msg.includes('cancelled')) {
        console.log('Camera capture cancelled by user');
        return;
      }
      console.error('Camera plugin error:', e);
      alert('Camera error: ' + msg + '\nOpening camera / file picker fallback...');
      triggerFallbackFileInput('image/*', 'environment', cb);
    }
  } else {
    // Non-native browser or Camera plugin unavailable
    triggerFallbackFileInput('image/*', 'environment', cb);
  }
});

// 2. Gallery Option
$('picker-opt-gallery')?.addEventListener('click', async () => {
  const cb = activePickerCallback;
  closeNativeFilePicker();

  const Camera = isNativeApp() ? getCapacitorPlugin('Camera') : null;
  if (Camera && typeof Camera.getPhoto === 'function') {
    try {
      const photo = await Camera.getPhoto({
        quality: 85,
        allowEditing: false,
        resultType: 'dataUrl',
        source: 'PHOTOS'
      });

      let blob = null;
      if (photo.dataUrl) {
        blob = dataUrlToBlob(photo.dataUrl);
      } else if (photo.webPath) {
        const response = await fetch(photo.webPath);
        blob = await response.blob();
      }

      if (blob) {
        const ext = photo.format || 'jpg';
        const file = new File([blob], `gallery_${Date.now()}.${ext}`, { type: blob.type || `image/${ext}` });
        if (cb) cb(file);
      } else {
        throw new Error('No image data received from photo library');
      }
    } catch (e) {
      const msg = e?.message || String(e);
      if (msg.includes('User cancelled') || msg.includes('canceled') || msg.includes('cancelled')) {
        console.log('Gallery selection cancelled by user');
        return;
      }
      console.error('Gallery plugin error:', e);
      alert('Gallery error: ' + msg + '\nOpening photo picker fallback...');
      triggerFallbackFileInput('image/*', null, cb);
    }
  } else {
    triggerFallbackFileInput('image/*', null, cb);
  }
});

// 3. Document / PDF Option
$('picker-opt-doc')?.addEventListener('click', () => {
  const cb = activePickerCallback;
  closeNativeFilePicker();
  triggerFallbackFileInput('application/pdf,image/*', null, cb);
});


// Wire file picker trigger in My Files
let myFilesPendingFile = null;
const myFilePickBtn = $('my-file-pick-btn');
if (myFilePickBtn) {
  myFilePickBtn.addEventListener('click', () => {
    openNativeFilePicker((file) => {
      myFilesPendingFile = file;
      const label = $('my-file-picked-name');
      if (label) {
        label.textContent = `${file.name} (${formatBytes(file.size)})`;
        label.style.color = 'var(--ink)';
      }
    });
  });
}

// Wire comment attachment triggers to native picker
const idcAttachBtn = document.querySelector('.idc-attach-btn');
if (idcAttachBtn) {
  idcAttachBtn.addEventListener('click', (e) => {
    e.preventDefault();
    openNativeFilePicker((file) => {
      window.idcPendingCommentFile = file;
      const msg = $('idc-comment-msg');
      if (msg) {
        msg.textContent = `Attached: ${file.name} (${formatBytes(file.size)})`;
        msg.className = 'msg ok';
      }
    });
  });
}

const modalAttachBtn = document.querySelector('.comment-attach-btn');
if (modalAttachBtn) {
  modalAttachBtn.addEventListener('click', (e) => {
    e.preventDefault();
    openNativeFilePicker((file) => {
      pendingCommentAttachment = file;
      const preview = $('comment-attachment-preview');
      const kind = classifyFile(file);
      preview.classList.remove('hidden');
      preview.innerHTML = `${kind === 'image' ? '🖼️' : '📄'} ${escapeHtml(file.name)} (${formatBytes(file.size)}) <button type="button" class="btn-text-small" id="comment-attachment-remove">Remove</button>`;
      $('comment-attachment-remove')?.addEventListener('click', () => {
        pendingCommentAttachment = null;
        preview.classList.add('hidden');
        preview.innerHTML = '';
      });
    });
  });
}

// =========================================================
// TASK COMMENTS (boss <-> employee chat, per task)
// =========================================================
let currentCommentsTaskId = null;
let pendingCommentAttachment = null; // { file, kind } chosen but not yet uploaded

$('comments-close').addEventListener('click', () => {
  $('comments-modal').classList.add('hidden');
  currentCommentsTaskId = null;
  pendingCommentAttachment = null;
});

async function openCommentsModal(taskId, taskTitle) {
  currentCommentsTaskId = taskId;
  pendingCommentAttachment = null;
  $('comments-title').textContent = `Comments — ${taskTitle}`;
  $('comment-message').value = '';
  $('comment-file').value = '';
  $('comment-msg').textContent = '';
  $('comment-attachment-preview').classList.add('hidden');
  $('comment-attachment-preview').innerHTML = '';
  $('comments-modal').classList.remove('hidden');
  await loadComments(taskId);
}

async function loadComments(taskId, listId = 'comments-list') {
  const list = $(listId);
  list.innerHTML = '<p style="color:#5B6472;font-style:italic;">Loading...</p>';

  const { data, error } = await sb
    .from('task_comments')
    .select('*, author_profile:profiles!task_comments_author_fkey(full_name)')
    .eq('task_id', taskId)
    .order('created_at', { ascending: true });

  if (error) {
    list.innerHTML = `<p style="color:var(--red);">Could not load comments: ${escapeHtml(error.message)}${error.message.includes('does not exist') ? ' — have you run supabase-migration-v3.sql yet?' : ''}</p>`;
    return;
  }

  if (!data || data.length === 0) {
    list.innerHTML = '<p style="color:#5B6472;font-style:italic;">No comments yet — start the conversation below.</p>';
    return;
  }

  list.innerHTML = data.map(c => {
    const mine = c.author === currentUser.id;
    const when = new Date(c.created_at).toLocaleString(undefined, {
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
    });
    let attachmentHtml = '';
    if (c.attachment_url) {
      const sizeTag = c.attachment_size ? ` · ${formatBytes(c.attachment_size)}` : '';
      if (c.attachment_type === 'image') {
        attachmentHtml = `<a href="${c.attachment_url}" target="_blank" rel="noopener"><img src="${c.attachment_url}" class="comment-attachment-img" alt="${escapeHtml(c.attachment_name || 'attachment')}"></a>`;
      } else {
        attachmentHtml = `<a href="${c.attachment_url}" target="_blank" rel="noopener" class="comment-attachment-file">📄 ${escapeHtml(c.attachment_name || 'file.pdf')}${sizeTag}</a>`;
      }
    }
    return `
      <div class="comment-bubble ${mine ? 'mine' : ''}">
        <div class="comment-author">${escapeHtml(c.author_profile?.full_name || 'Someone')} <span class="comment-time">${when}</span></div>
        ${c.message ? `<div class="comment-text">${escapeHtml(c.message)}</div>` : ''}
        ${attachmentHtml}
      </div>
    `;
  }).join('');

  list.scrollTop = list.scrollHeight;
}

$('comment-file')?.addEventListener('change', () => {
  const file = $('comment-file').files[0];
  const preview = $('comment-attachment-preview');
  if (!file) {
    preview.classList.add('hidden');
    preview.innerHTML = '';
    pendingCommentAttachment = null;
    return;
  }
  const kind = classifyFile(file);
  if (!kind) {
    $('comment-msg').textContent = 'Only images or PDF files are supported.';
    $('comment-msg').className = 'msg err';
    $('comment-file').value = '';
    return;
  }
  pendingCommentAttachment = file;
  preview.classList.remove('hidden');
  preview.innerHTML = `${kind === 'image' ? '🖼️' : '📄'} ${escapeHtml(file.name)} (${formatBytes(file.size)}) <button type="button" class="btn-text-small" id="comment-attachment-remove">Remove</button>`;
  $('comment-attachment-remove')?.addEventListener('click', () => {
    pendingCommentAttachment = null;
    $('comment-file').value = '';
    preview.classList.add('hidden');
    preview.innerHTML = '';
  });
});

$('comment-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('comment-msg');
  msg.textContent = '';
  msg.className = 'msg';

  const message = $('comment-message').value.trim();
  if (!message && !pendingCommentAttachment) {
    msg.textContent = 'Write something or attach a file first.';
    msg.className = 'msg err';
    return;
  }

  const sendBtn = e.target.querySelector('button[type="submit"]');
  sendBtn.disabled = true;
  sendBtn.textContent = 'Sending...';

  let attachment = null;
  try {
    if (pendingCommentAttachment) {
      attachment = await uploadFileToStorage(pendingCommentAttachment, `task-comments/${currentCommentsTaskId}`);
    }
  } catch (err) {
    msg.textContent = err.message;
    msg.className = 'msg err';
    sendBtn.disabled = false;
    sendBtn.textContent = 'Send';
    return;
  }

  const { error } = await sb.from('task_comments').insert({
    task_id: currentCommentsTaskId,
    author: currentUser.id,
    message: message || null,
    attachment_url: attachment?.url || null,
    attachment_name: attachment?.name || null,
    attachment_type: attachment?.type || null,
    attachment_size: attachment?.size || 0
  });

  sendBtn.disabled = false;
  sendBtn.textContent = 'Send';

  if (error) {
    msg.textContent = error.message;
    msg.className = 'msg err';
    return;
  }

  $('comment-message').value = '';
  if ($('comment-file')) $('comment-file').value = '';
  pendingCommentAttachment = null;
  $('comment-attachment-preview').classList.add('hidden');
  $('comment-attachment-preview').innerHTML = '';
  await loadComments(currentCommentsTaskId);

  const t = allTasksCache.find(x => x.id === currentCommentsTaskId);
  if (t) {
    const recipient = currentProfile.role === 'boss' ? t.assigned_to : await getBossId();
    if (recipient && recipient !== currentUser.id) {
      await createNotification(recipient, 'comment', 'New comment', `${currentProfile.full_name} commented on: "${t.title}"`, t.id);
    }
  }
});

// =========================================================
// MY FILES — employee's private upload locker with 50 MB quota
// =========================================================
let myFilesTotalBytes = 0;

async function loadMyFiles() {
  const grid = $('my-files-grid');
  if (!grid) return; // only exists on the employee dashboard

  const { data, error } = await sb
    .from('employee_files')
    .select('*')
    .eq('employee_id', currentUser.id)
    .order('created_at', { ascending: false });

  if (error) {
    grid.innerHTML = `<p class="notice-empty">Couldn't load your files${error.message.includes('does not exist') ? ' — this feature needs supabase-migration-v3.sql run first' : ''}.</p>`;
    $('my-files-count').textContent = '0';
    return;
  }

  $('my-files-count').textContent = data.length;

  // Calculate total space used by this employee
  myFilesTotalBytes = data.reduce((acc, f) => acc + (Number(f.file_size) || 0), 0);
  const usedMb = (myFilesTotalBytes / (1024 * 1024)).toFixed(1);
  const pct = Math.min(100, Math.round((myFilesTotalBytes / EMPLOYEE_STORAGE_LIMIT_BYTES) * 100));

  const usedEl = $('my-storage-used-text');
  const pctEl = $('my-storage-pct-text');
  const fillEl = $('my-files-progress-fill');
  if (usedEl) usedEl.textContent = `${usedMb} MB / 50.0 MB`;
  if (pctEl) pctEl.textContent = `${pct}%`;
  if (fillEl) {
    fillEl.style.width = `${pct}%`;
    fillEl.classList.toggle('full', pct >= 95);
  }

  if (data.length === 0) {
    grid.innerHTML = '<p class="notice-empty">Nothing uploaded yet.</p>';
    return;
  }

  grid.innerHTML = data.map(f => {
    const sizeStr = f.file_size ? formatBytes(f.file_size) : '';
    return `
      <div class="my-file-card">
        ${f.file_type === 'image'
          ? `<a href="${f.file_url}" target="_blank" rel="noopener"><img src="${f.file_url}" class="my-file-thumb" alt="${escapeHtml(f.file_name)}"></a>`
          : `<a href="${f.file_url}" target="_blank" rel="noopener" class="my-file-icon">📄</a>`
        }
        <div class="my-file-info">
          <div class="my-file-name" title="${escapeHtml(f.file_name)}">${escapeHtml(f.file_name)}</div>
          ${f.note ? `<div class="my-file-note">${escapeHtml(f.note)}</div>` : ''}
          <div class="my-file-date">${formatDate(f.created_at)}${sizeStr ? ` · ${sizeStr}` : ''}</div>
        </div>
        <button class="btn-text-small" data-delete-file="${f.id}" data-file-url="${escapeHtml(f.file_url)}" data-file-name="${escapeHtml(f.file_name)}">Delete</button>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('button[data-delete-file]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ok = confirm(`Delete "${btn.dataset.fileName}"? This can't be undone.`);
      if (!ok) return;
      btn.disabled = true;

      // 1. Delete object from Supabase Storage
      const storagePath = getStoragePathFromUrl(btn.dataset.fileUrl);
      if (storagePath) {
        await sb.storage.from('attachments').remove([storagePath]);
      }

      // 2. Delete database record
      const { error } = await sb.from('employee_files').delete().eq('id', btn.dataset.deleteFile);
      if (error) { alert('Could not delete: ' + error.message); btn.disabled = false; return; }
      await loadMyFiles();
    });
  });
}

const myFileForm = $('my-file-form');
if (myFileForm) {
  myFileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('my-file-msg');
    msg.textContent = '';
    msg.className = 'msg';

    const file = myFilesPendingFile || ($('my-file-input') ? $('my-file-input').files[0] : null);
    const note = $('my-file-note').value.trim();
    if (!file) {
      msg.textContent = 'Choose or capture a file first.';
      msg.className = 'msg err';
      return;
    }

    // Check if new file exceeds the 50 MB employee storage limit
    if (myFilesTotalBytes + file.size > EMPLOYEE_STORAGE_LIMIT_BYTES) {
      msg.textContent = `Upload rejected: this file would exceed your 50 MB storage limit. Currently used: ${(myFilesTotalBytes / (1024 * 1024)).toFixed(1)} MB.`;
      msg.className = 'msg err';
      return;
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Uploading...';

    try {
      const uploaded = await uploadFileToStorage(file, `employee-files/${currentUser.id}`);
      const { error } = await sb.from('employee_files').insert({
        employee_id: currentUser.id,
        file_url: uploaded.url,
        file_name: uploaded.name,
        file_type: uploaded.type,
        file_size: uploaded.size,
        note: note || null
      });
      if (error) throw error;

      msg.textContent = `Uploaded successfully (${formatBytes(uploaded.size)}).`;
      msg.className = 'msg ok';
      e.target.reset();
      myFilesPendingFile = null;
      const label = $('my-file-picked-name');
      if (label) {
        label.textContent = 'No file selected';
        label.style.color = 'var(--slate)';
      }
      await loadMyFiles();
    } catch (err) {
      msg.textContent = err.message;
      msg.className = 'msg err';
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Upload';
    }
  });
}

// =========================================================
// BOSS STORAGE MANAGEMENT (Phase C)
// =========================================================
let bossStorageFilesCache = [];

async function loadBossStorageData() {
  if (currentProfile?.role !== 'boss') return;
  const tbody = $('storage-files-tbody');
  const empGrid = $('storage-emp-list');
  if (!tbody || !empGrid) return;

  tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--slate);">Loading storage data...</td></tr>';
  empGrid.innerHTML = '<p class="notice-empty">Loading employee usage...</p>';

  // Fetch all employee files (requires v10 migration RLS policy)
  const { data: files, error } = await sb
    .from('employee_files')
    .select('*, employee:profiles!employee_files_employee_id_fkey(id, full_name)')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error loading boss storage data:', error);
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--red);">Could not load storage data: ${escapeHtml(error.message)} (run supabase-migration-v10.sql)</td></tr>`;
    empGrid.innerHTML = '<p class="notice-empty">Could not load employee usage breakdown.</p>';
    return;
  }

  bossStorageFilesCache = files || [];
  renderBossStorageView();
  if (typeof loadBossSurveyStoragePhotos === 'function') {
    await loadBossSurveyStoragePhotos();
  }
}

function renderBossStorageView() {
  const files = bossStorageFilesCache;
  const totalBytes = files.reduce((acc, f) => acc + (Number(f.file_size) || 0), 0);
  const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
  const totalPct = Math.min(100, ((totalBytes / TOTAL_STORAGE_LIMIT_BYTES) * 100).toFixed(2));
  const freeBytes = Math.max(0, TOTAL_STORAGE_LIMIT_BYTES - totalBytes);

  // 1. Overall Progress Bar & Numbers
  const totalTag = $('storage-total-tag');
  const meterText = $('storage-meter-text');
  const fillEl = $('storage-progress-fill');
  const freeText = $('storage-free-text');

  if (totalTag) totalTag.textContent = `${totalMb} MB / 1 GB`;
  if (meterText) meterText.textContent = `${totalMb} MB of 1,024 MB (${totalPct}%)`;
  if (fillEl) {
    fillEl.style.width = `${Math.max(1, totalPct)}%`;
    fillEl.classList.toggle('warning', totalPct >= 85);
  }
  if (freeText) freeText.textContent = `${formatBytes(freeBytes)} free`;

  // 2. Per-Employee Usage Cards
  const empGrid = $('storage-emp-list');
  const filterSelect = $('storage-filter-emp');
  const selectedFilter = filterSelect ? filterSelect.value : '';

  // Aggregate files by employee
  const usageByEmp = {}; // empId -> { id, name, count, bytes, files: [] }
  employeesCache.forEach(emp => {
    usageByEmp[emp.id] = { id: emp.id, name: emp.full_name, count: 0, bytes: 0, files: [] };
  });

  files.forEach(f => {
    const empId = f.employee_id;
    const empName = f.employee?.full_name || 'Unknown Employee';
    if (!usageByEmp[empId]) {
      usageByEmp[empId] = { id: empId, name: empName, count: 0, bytes: 0, files: [] };
    }
    const b = Number(f.file_size) || 0;
    usageByEmp[empId].count++;
    usageByEmp[empId].bytes += b;
    usageByEmp[empId].files.push(f);
  });

  if (empGrid) {
    const empList = Object.values(usageByEmp).sort((a, b) => b.bytes - a.bytes);
    if (empList.length === 0) {
      empGrid.innerHTML = '<p class="notice-empty">No employees found.</p>';
    } else {
      empGrid.innerHTML = empList.map(u => {
        const empMb = (u.bytes / (1024 * 1024)).toFixed(1);
        const empPct = Math.min(100, Math.round((u.bytes / EMPLOYEE_STORAGE_LIMIT_BYTES) * 100));
        return `
          <div class="storage-emp-card">
            <div class="sec-head">
              <span class="chip ${getAvatarColorClass(u.name)}">${getInitials(u.name)}</span>
              <span class="sec-name" title="${escapeHtml(u.name)}">${escapeHtml(u.name)}</span>
            </div>
            <div class="sec-stats">
              <span>${u.count} file${u.count === 1 ? '' : 's'}</span>
              <span><strong>${empMb} MB</strong> / 50 MB (${empPct}%)</span>
            </div>
            <div class="my-files-progress-bar" style="margin:2px 0;">
              <div class="my-files-progress-fill ${empPct >= 95 ? 'full' : ''}" style="width:${empPct}%;"></div>
            </div>
            <div class="sec-actions">
              ${u.count > 0 ? `
                <button type="button" class="btn-secondary-small btn-delete-all-emp" data-emp-id="${u.id}" data-emp-name="${escapeHtml(u.name)}" data-emp-count="${u.count}">
                  🗑️ Delete all (${u.count})
                </button>
              ` : '<span style="font-size:11px;color:var(--slate);">No files stored</span>'}
            </div>
          </div>
        `;
      }).join('');

      // Wire "Delete all files of this employee" buttons
      empGrid.querySelectorAll('.btn-delete-all-emp').forEach(btn => {
        btn.addEventListener('click', async () => {
          const empId = btn.dataset.empId;
          const empName = btn.dataset.empName;
          const count = btn.dataset.empCount;
          const confirmed = confirm(`Are you sure you want to permanently delete ALL ${count} files for ${empName}? This will remove them from Supabase Storage and database.`);
          if (!confirmed) return;

          btn.disabled = true;
          btn.textContent = 'Deleting...';

          try {
            const empFiles = usageByEmp[empId]?.files || [];
            const pathsToRemove = empFiles.map(f => getStoragePathFromUrl(f.file_url)).filter(Boolean);

            // 1. Remove storage objects in batch
            if (pathsToRemove.length > 0) {
              await sb.storage.from('attachments').remove(pathsToRemove);
            }

            // 2. Remove database rows
            const { error: delErr } = await sb.from('employee_files').delete().eq('employee_id', empId);
            if (delErr) throw delErr;

            alert(`Deleted all files for ${empName}.`);
            await loadBossStorageData();
          } catch (e) {
            console.error('Delete all error:', e);
            alert('Could not delete files: ' + e.message);
            btn.disabled = false;
            btn.textContent = `🗑️ Delete all (${count})`;
          }
        });
      });
    }
  }

  // Populate employee filter dropdown
  if (filterSelect) {
    const currentVal = filterSelect.value;
    filterSelect.innerHTML = '<option value="">All employees</option>' + employeesCache.map(e => `
      <option value="${e.id}" ${e.id === currentVal ? 'selected' : ''}>${escapeHtml(e.full_name)}</option>
    `).join('');
  }

  // 3. Render Files Directory Table (metadata only, no preview / download)
  renderBossStorageTable();
}

function renderBossStorageTable() {
  const tbody = $('storage-files-tbody');
  const filterSelect = $('storage-filter-emp');
  const countTag = $('storage-files-count');
  if (!tbody) return;

  const selectedEmpId = filterSelect ? filterSelect.value : '';
  let filtered = bossStorageFilesCache;
  if (selectedEmpId) {
    filtered = filtered.filter(f => f.employee_id === selectedEmpId);
  }

  if (countTag) countTag.textContent = `${filtered.length} file${filtered.length === 1 ? '' : 's'}`;

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--slate);padding:24px;">No files found.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(f => {
    const empName = f.employee?.full_name || 'Unknown Employee';
    const sizeStr = formatBytes(f.file_size || 0);
    const dateStr = formatDate(f.created_at);
    const icon = f.file_type === 'image' ? '🖼️' : '📄';
    return `
      <tr class="storage-row">
        <td class="st-cell-file" data-label="File Name">
          <span class="st-file-title" style="font-weight:600;display:inline-flex;align-items:center;gap:6px;">
            <span>${icon}</span>
            <span>${escapeHtml(f.file_name)}</span>
          </span>
          ${f.note ? `<div class="st-file-note" style="font-size:11px;color:var(--slate);margin-top:2px;">${escapeHtml(f.note)}</div>` : ''}
        </td>
        <td class="st-cell-owner" data-label="Employee / Owner">${escapeHtml(empName)}</td>
        <td class="st-cell-size" data-label="File Size"><span class="tag">${sizeStr}</span></td>
        <td class="st-cell-date" data-label="Date Uploaded">${dateStr}</td>
        <td class="st-cell-actions" data-label="Actions">
          <button type="button" class="btn-text-small btn-del-storage-file" data-file-id="${f.id}" data-file-url="${escapeHtml(f.file_url)}" data-file-name="${escapeHtml(f.file_name)}" style="color:var(--red);">
            Delete
          </button>
        </td>
      </tr>
    `;
  }).join('');

  // Wire individual delete buttons
  tbody.querySelectorAll('.btn-del-storage-file').forEach(btn => {
    btn.addEventListener('click', async () => {
      const fileName = btn.dataset.fileName;
      const fileId = btn.dataset.fileId;
      const fileUrl = btn.dataset.fileUrl;

      const confirmed = confirm(`Permanently delete "${fileName}"? This will delete the stored file from Supabase Storage and remove the database record.`);
      if (!confirmed) return;

      btn.disabled = true;
      btn.textContent = 'Deleting...';

      try {
        // 1. Delete from Supabase Storage
        const storagePath = getStoragePathFromUrl(fileUrl);
        if (storagePath) {
          await sb.storage.from('attachments').remove([storagePath]);
        }

        // 2. Delete database record
        const { error } = await sb.from('employee_files').delete().eq('id', fileId);
        if (error) throw error;

        await loadBossStorageData();
      } catch (e) {
        console.error('Delete file error:', e);
        alert('Could not delete file: ' + e.message);
        btn.disabled = false;
        btn.textContent = 'Delete';
      }
    });
  });
}

// Wire Storage management events
$('storage-refresh-btn')?.addEventListener('click', () => loadBossStorageData());
$('storage-filter-emp')?.addEventListener('change', () => renderBossStorageTable());

// =========================================================
// PRESENCE — "online now" / "last seen" tracking
//
// Supabase Auth's own last-sign-in log isn't safely readable from the
// browser with the app's public key (that needs an admin key, which must
// never be shipped client-side). Instead we track a simple last_seen_at
// timestamp on each profile, refreshed every ~45s while the dashboard is
// open — this also captures "still active" more usefully than a one-time
// login timestamp would.
// =========================================================
let presenceHeartbeatId = null;

async function updateLastSeen() {
  if (!currentUser) return;
  const now = new Date().toISOString();
  const { error } = await sb.from('profiles').update({ last_seen_at: now }).eq('id', currentUser.id);
  if (error) {
    console.error('Could not update last_seen_at (check that supabase-migration-v5.sql has been run):', error.message);
    return;
  }
  if (currentProfile) currentProfile.last_seen_at = now;
}

async function refreshPresenceDisplays() {
  if (!currentProfile) return;
  if (currentProfile.role === 'boss') {
    await loadEmployees();
    renderTeamStatus();
  } else {
    const { data: dir } = await sb
      .from('profiles')
      .select('id, full_name, last_seen_at')
      .eq('role', 'employee');
    employeeDirectoryCache = dir || [];
    renderTeamStatus();
    renderMyIdCard();
  }
}

function startPresenceHeartbeat() {
  stopPresenceHeartbeat();
  updateLastSeen();
  presenceHeartbeatId = setInterval(async () => {
    await updateLastSeen();
    await refreshPresenceDisplays();
  }, 45000);
}

function stopPresenceHeartbeat() {
  if (presenceHeartbeatId) {
    clearInterval(presenceHeartbeatId);
    presenceHeartbeatId = null;
  }
}

function getOnlineStatus(lastSeenAt) {
  if (!lastSeenAt) return { online: false, label: 'Offline' };
  const diffMs = Date.now() - new Date(lastSeenAt).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 2) return { online: true, label: 'Online now' };
  if (mins < 60) return { online: false, label: `Last seen ${mins}m ago` };
  const hours = Math.floor(mins / 60);
  if (hours < 24) return { online: false, label: `Last seen ${hours}h ago` };
  const days = Math.floor(hours / 24);
  return { online: false, label: `Last seen ${days}d ago` };
}

const TEAM_STATUS_PREVIEW_COUNT = 6;
let teamStatusExpanded = false;
let teamStatusQuery = '';

function renderTeamStatusRows(rowsWrap, sorted, taskCountByEmp) {
  if (!rowsWrap) return;
  const q = teamStatusExpanded ? teamStatusQuery.trim().toLowerCase() : '';
  const filtered = q
    ? sorted.filter(e => (e.full_name || '').toLowerCase().includes(q))
    : sorted;
  const visible = teamStatusExpanded ? filtered : filtered.slice(0, TEAM_STATUS_PREVIEW_COUNT);

  if (visible.length === 0) {
    rowsWrap.innerHTML = '<p class="notice-empty">No matching teammates.</p>';
    return;
  }

  rowsWrap.innerHTML = visible.map(e => {
    const status = getOnlineStatus(e.last_seen_at);
    const taskCount = taskCountByEmp.get(e.id) || 0;
    return `
      <div class="team-status-row" data-employee-id="${e.id}" data-employee-name="${escapeHtml(e.full_name)}">
        <span class="chip ${getAvatarColorClass(e.full_name)}">${getInitials(e.full_name)}</span>
        <span class="team-status-name">${escapeHtml(e.full_name)}</span>
        <span class="team-status-badge ${status.online ? 'online' : ''}">
          <span class="ic-status-dot ${status.online ? '' : 'offline'}"></span>${escapeHtml(status.label)}
        </span>
        <span class="team-status-taskcount">${taskCount} task${taskCount === 1 ? '' : 's'}</span>
      </div>
    `;
  }).join('');
}

function renderTeamStatus() {
  const isBoss = currentProfile?.role === 'boss';
  const list = $(isBoss ? 'team-status-list-boss' : 'team-status-list');
  const tag = $(isBoss ? 'team-status-count-boss' : 'team-status-count');
  if (!list) return;

  // Boss sees every employee (boss isn't in employeesCache themselves, so no
  // self-exclusion needed); an employee sees their peers, excluding themselves.
  const source = isBoss ? employeesCache : employeeDirectoryCache;
  const others = isBoss ? source : source.filter(e => e.id !== currentUser.id);
  tag.textContent = source.length;

  if (others.length === 0) {
    list.innerHTML = '<p class="notice-empty">No other teammates yet.</p>';
    return;
  }

  const taskCountByEmp = new Map();
  for (let i = 0; i < allTasksCache.length; i++) {
    const t = allTasksCache[i];
    if (t.status !== 'complete' && t.assigned_to) {
      taskCountByEmp.set(t.assigned_to, (taskCountByEmp.get(t.assigned_to) || 0) + 1);
    }
  }

  let onlineCount = 0;
  const sorted = [...others].sort((a, b) => {
    const aOnline = getOnlineStatus(a.last_seen_at).online;
    const bOnline = getOnlineStatus(b.last_seen_at).online;
    if (aOnline !== bOnline) return aOnline ? -1 : 1;
    return (a.full_name || '').localeCompare(b.full_name || '', undefined, { sensitivity: 'base' });
  });
  for (let i = 0; i < sorted.length; i++) {
    if (getOnlineStatus(sorted[i].last_seen_at).online) onlineCount++;
    else break;
  }

  const hasMore = sorted.length > TEAM_STATUS_PREVIEW_COUNT;
  list.innerHTML = `
    <div class="ts-summary"><strong>${onlineCount}</strong> online of <strong>${sorted.length}</strong></div>
    ${teamStatusExpanded ? `<input type="search" class="ts-search-input theme-input" placeholder="Search teammates..." value="${escapeHtml(teamStatusQuery)}">` : ''}
    <div class="ts-rows"></div>
    ${hasMore ? `<button type="button" class="btn-secondary btn-small ts-toggle-btn">${teamStatusExpanded ? 'Show less' : `View all (${sorted.length})`}</button>` : ''}
  `;

  const rowsWrap = list.querySelector('.ts-rows');
  renderTeamStatusRows(rowsWrap, sorted, taskCountByEmp);

  list.querySelector('.ts-search-input')?.addEventListener('input', (e) => {
    teamStatusQuery = e.target.value || '';
    renderTeamStatusRows(rowsWrap, sorted, taskCountByEmp);
  });

  list.querySelector('.ts-toggle-btn')?.addEventListener('click', () => {
    teamStatusExpanded = !teamStatusExpanded;
    if (!teamStatusExpanded) teamStatusQuery = '';
    renderTeamStatus();
  });

  rowsWrap.addEventListener('click', (e) => {
    const row = e.target.closest('.team-status-row');
    if (row) {
      openFullTasksModal(row.dataset.employeeId, row.dataset.employeeName);
    }
  });
}

// =========================================================
// HOLIDAY CALENDAR (employee dashboard widget)
// Transcribed from the official 2026 public/restricted holiday circular.
// When next year's circular comes out, add a new year block here.
// =========================================================
// =========================================================
// DYNAMIC HOLIDAY CALENDAR (Supabase-backed with offline localStorage cache)
// =========================================================
const holidaysCacheByYear = {}; // in-memory cache: { [year]: [ { id, date, name, type, repeats_yearly } ] }

async function loadHolidaysForYear(year, forceRefresh = false) {
  const y = Number(year);
  if (!y || isNaN(y)) return [];

  // Check in-memory cache unless forceRefresh
  if (!forceRefresh && holidaysCacheByYear[y] && Array.isArray(holidaysCacheByYear[y])) {
    return holidaysCacheByYear[y];
  }

  // Check localStorage cache for instant offline access
  const storageKey = 'holidays_' + y;
  if (!forceRefresh) {
    try {
      const cached = localStorage.getItem(storageKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          holidaysCacheByYear[y] = parsed;
        }
      }
    } catch (e) {}
  }

  // If we already have memory cache and not forcing refresh, return it
  if (!forceRefresh && holidaysCacheByYear[y] && holidaysCacheByYear[y].length > 0) {
    return holidaysCacheByYear[y];
  }

  // Fetch from Supabase
  try {
    const startDate = `${y}-01-01`;
    const endDate = `${y}-12-31`;
    const { data, error } = await sb
      .from('holidays')
      .select('id, holiday_date, name, type, repeats_yearly')
      .gte('holiday_date', startDate)
      .lte('holiday_date', endDate)
      .order('holiday_date', { ascending: true });

    if (error) {
      console.warn(`Could not load holidays for ${y} from Supabase:`, error.message);
      return holidaysCacheByYear[y] || [];
    }

    const normalized = (data || []).map(r => ({
      id: r.id,
      date: r.holiday_date,
      name: r.name,
      type: r.type || 'gazetted',
      repeats_yearly: Boolean(r.repeats_yearly)
    }));

    holidaysCacheByYear[y] = normalized;
    try {
      localStorage.setItem(storageKey, JSON.stringify(normalized));
    } catch (e) {}

    return normalized;
  } catch (err) {
    console.error(`Error loading holidays for ${y}:`, err);
    return holidaysCacheByYear[y] || [];
  }
}

function getHolidaysForYear(year) {
  const y = Number(year);
  if (holidaysCacheByYear[y] && Array.isArray(holidaysCacheByYear[y])) {
    return holidaysCacheByYear[y];
  }
  try {
    const cached = localStorage.getItem('holidays_' + y);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) {
        holidaysCacheByYear[y] = parsed;
        return parsed;
      }
    }
  } catch (e) {}
  return [];
}

function getWeeklyOffs(year) {
  const offs = [];
  const d = new Date(year, 0, 1);
  const satCountByMonth = {};

  while (d.getFullYear() === year) {
    const dow = d.getDay(); // 0 = Sunday, 6 = Saturday
    if (dow === 0) {
      offs.push({ date: toDateStr(d), name: 'साप्ताहिक अवकाश (रविवार)', type: 'weekly' });
    } else if (dow === 6) {
      const key = d.getMonth();
      satCountByMonth[key] = (satCountByMonth[key] || 0) + 1;
      if (satCountByMonth[key] === 2) {
        offs.push({ date: toDateStr(d), name: 'द्वितीय शनिवार', type: 'weekly' });
      }
    }
    d.setDate(d.getDate() + 1);
  }
  return offs;
}

function getAllHolidays(year) {
  const y = Number(year);
  const fixed = getHolidaysForYear(y);
  const known = new Set(fixed.map(h => h.date));
  const weekly = getWeeklyOffs(y).filter(h => !known.has(h.date));
  return [...fixed, ...weekly].sort((a, b) => a.date.localeCompare(b.date));
}

let holidayListExpanded = false;
async function renderHolidayWidget() {
  const isBoss = currentProfile?.role === 'boss';
  const nextEl = $(isBoss ? 'holiday-next-boss' : 'holiday-next');
  const listEl = $(isBoss ? 'holiday-list-boss' : 'holiday-list');
  if (!nextEl || !listEl) return;

  const today = new Date();
  const todayStr = toDateStr(today);
  const year = today.getFullYear();

  // Set dynamic year tags on boss and employee dashboard cards
  const tagBoss = $('holiday-year-tag-boss');
  const tagEmp = $('holiday-year-tag');
  if (tagBoss) tagBoss.textContent = year;
  if (tagEmp) tagEmp.textContent = year;

  await loadHolidaysForYear(year);
  const curDbHolidays = getHolidaysForYear(year);

  // If no holidays have been added for this year in the database:
  if (curDbHolidays.length === 0) {
    let emptyHtml = `<div class="hn-name" style="font-size:13px;color:var(--slate);line-height:1.4;">Holiday list for ${year} not added yet.</div>`;
    if (isBoss) {
      emptyHtml += `<button type="button" class="btn-secondary btn-sm" id="${isBoss ? 'widget-add-holidays-boss' : 'widget-add-holidays'}" style="margin-top:8px;">➕ Add holidays</button>`;
    }
    nextEl.innerHTML = emptyHtml;
    listEl.innerHTML = '';
    const addBtn = $(isBoss ? 'widget-add-holidays-boss' : 'widget-add-holidays');
    if (addBtn) {
      addBtn.onclick = () => openManageHolidaysModal(year);
    }
    const viewAllBtn = $(isBoss ? 'holiday-view-all-btn-boss' : 'holiday-view-all-btn');
    if (viewAllBtn) viewAllBtn.textContent = 'View Full Calendar →';
    return;
  }

  let all = getAllHolidays(year);

  // Only gazetted and company holidays count for "next holiday in N days"
  const isQualifyingHoliday = h => h.type === 'gazetted' || h.type === 'company';
  let qualifyingUpcoming = all.filter(h => isQualifyingHoliday(h) && h.date >= todayStr);

  // Across year boundary: if no more qualifying holidays left in current year or late in year (Nov/Dec), load next year
  if (qualifyingUpcoming.length === 0 || today.getMonth() >= 10) {
    await loadHolidaysForYear(year + 1);
    all = all.concat(getAllHolidays(year + 1));
    qualifyingUpcoming = all.filter(h => isQualifyingHoliday(h) && h.date >= todayStr);
  }

  const allUpcoming = all.filter(h => h.date >= todayStr);

  if (qualifyingUpcoming.length === 0) {
    nextEl.innerHTML = '<div class="hn-name" style="font-size:13px;color:var(--slate);">No upcoming gazetted or company holidays.</div>';
  } else {
    const next = qualifyingUpcoming[0];
    const days = Math.round((parseDateStr(next.date) - parseDateStr(todayStr)) / (1000 * 60 * 60 * 24));
    const dayLabel = days === 0 ? 'Today! 🎊' : days === 1 ? 'Tomorrow' : `in ${days} days`;
    nextEl.innerHTML = `
      <span class="hn-days">${dayLabel}</span>
      <span class="hn-name">${escapeHtml(next.name)}</span>
      <span class="hn-date">${formatDate(next.date)}</span>
    `;
  }

  const typeLabel = {
    gazetted: 'Gazetted',
    restricted: 'Optional',
    company: 'Company',
    weekly: 'Weekly Off',
    public: 'Gazetted'
  };
  const showAll = holidayListExpanded;
  const visible = showAll ? allUpcoming.slice(0, 40) : allUpcoming.slice(0, 4);

  listEl.innerHTML = visible.map(h => `
    <div class="holiday-row ${h.type}">
      <div class="hr-date">${formatDate(h.date)}</div>
      <div class="hr-info">
        <div class="hr-name" title="${escapeHtml(h.name)}">${escapeHtml(h.name)}</div>
        <div class="hr-type"><span class="hbadge hbadge-${h.type}">${typeLabel[h.type] || h.type}</span></div>
      </div>
    </div>
  `).join('');

  const btn = $(isBoss ? 'holiday-view-all-btn-boss' : 'holiday-view-all-btn');
  if (btn) btn.textContent = 'View Full Calendar →';
}

// =========================================================
// BOSS MANAGE HOLIDAYS MODAL CONTROLLER
// =========================================================
let mhSelectedYear = new Date().getFullYear();
let mhHolidaysList = [];

function populateManageHolidaysYearSelect() {
  const sel = $('mh-year-select');
  if (!sel) return;
  if (sel.children.length === 0) {
    let html = '';
    for (let y = 2024; y <= 2035; y++) {
      html += `<option value="${y}">${y}</option>`;
    }
    sel.innerHTML = html;
  }
  sel.value = String(mhSelectedYear);
}

async function openManageHolidaysModal(year) {
  if (currentProfile?.role !== 'boss') {
    alert('Holiday management is restricted to administrators.');
    return;
  }
  if (year) mhSelectedYear = Number(year);
  else mhSelectedYear = calCurrentYear || new Date().getFullYear();

  populateManageHolidaysYearSelect();

  // Reset sub-panels
  $('mh-add-section')?.classList.add('hidden');
  $('mh-copy-section')?.classList.add('hidden');
  $('mh-paste-section')?.classList.add('hidden');

  $('manage-holidays-modal')?.classList.remove('hidden');

  try {
    history.pushState({ modal: 'manage-holidays' }, '');
  } catch (e) {}

  await loadAndRenderManageHolidays(mhSelectedYear);
}

function closeManageHolidaysModal() {
  $('manage-holidays-modal')?.classList.add('hidden');
  $('mh-add-section')?.classList.add('hidden');
  $('mh-copy-section')?.classList.add('hidden');
  $('mh-paste-section')?.classList.add('hidden');
  resetHolidayAddForm();
}

async function loadAndRenderManageHolidays(year) {
  mhSelectedYear = Number(year);
  populateManageHolidaysYearSelect();

  const prevYear = mhSelectedYear - 1;
  const prevLabel = $('mh-prev-year-label');
  if (prevLabel) prevLabel.textContent = prevYear;
  const copyFromLabel = $('mh-copy-from-year');
  if (copyFromLabel) copyFromLabel.textContent = prevYear;
  const copyToLabel = $('mh-copy-to-year');
  if (copyToLabel) copyToLabel.textContent = mhSelectedYear;
  const deleteYearLabel = $('mh-delete-year-label');
  if (deleteYearLabel) deleteYearLabel.textContent = mhSelectedYear;

  const data = await loadHolidaysForYear(mhSelectedYear, true);
  mhHolidaysList = data || [];

  renderManageHolidaysTable();
}

function renderManageHolidaysTable() {
  const tbody = $('mh-tbody');
  const emptyEl = $('mh-empty-msg');
  const countBadge = $('mh-count-badge');
  if (!tbody) return;

  const searchVal = ($('mh-search-input')?.value || '').trim().toLowerCase();
  const typeFilter = $('mh-filter-type')?.value || 'all';

  let filtered = mhHolidaysList;
  if (typeFilter !== 'all') {
    filtered = filtered.filter(h => h.type === typeFilter);
  }
  if (searchVal) {
    filtered = filtered.filter(h => h.name.toLowerCase().includes(searchVal) || h.date.includes(searchVal));
  }

  if (countBadge) {
    countBadge.textContent = `${mhHolidaysList.length} holiday${mhHolidaysList.length === 1 ? '' : 's'} in ${mhSelectedYear}`;
  }

  if (filtered.length === 0) {
    tbody.innerHTML = '';
    if (emptyEl) emptyEl.classList.remove('hidden');
    return;
  }

  if (emptyEl) emptyEl.classList.add('hidden');

  const dows = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const typeLabels = { gazetted: 'Gazetted', restricted: 'Restricted', company: 'Company' };

  tbody.innerHTML = filtered.map(h => {
    const d = parseDateStr(h.date);
    const dow = dows[d.getDay()] || '';
    const repeatsHtml = h.repeats_yearly
      ? '<span style="color:#10B981;font-weight:600;">✓ Yearly</span>'
      : '<span style="color:var(--slate);">No</span>';

    return `
      <tr>
        <td style="font-weight:600;white-space:nowrap;">${h.date}</td>
        <td style="color:var(--slate);white-space:nowrap;">${dow}</td>
        <td style="font-weight:600;">${escapeHtml(h.name)}</td>
        <td><span class="hbadge hbadge-${h.type}">${typeLabels[h.type] || h.type}</span></td>
        <td>${repeatsHtml}</td>
        <td style="text-align:right;">
          <div class="mh-table-actions">
            <button type="button" class="btn-secondary mh-btn-action" data-edit-id="${h.id}" title="Edit holiday">✏️ Edit</button>
            <button type="button" class="btn-secondary mh-btn-action" data-delete-id="${h.id}" data-delete-name="${escapeHtml(h.name)}" data-delete-date="${h.date}" style="color:var(--red);" title="Delete holiday">🗑️ Delete</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  // Attach action handlers
  tbody.querySelectorAll('[data-edit-id]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.editId;
      const item = mhHolidaysList.find(h => h.id === id);
      if (item) startEditHoliday(item);
    };
  });

  tbody.querySelectorAll('[data-delete-id]').forEach(btn => {
    btn.onclick = async () => {
      const id = btn.dataset.deleteId;
      const name = btn.dataset.deleteName;
      const date = btn.dataset.deleteDate;
      await deleteHoliday(id, name, date);
    };
  });
}

function resetHolidayAddForm() {
  const form = $('mh-holiday-form');
  if (form) form.reset();
  if ($('mh-input-id')) $('mh-input-id').value = '';
  if ($('mh-form-title')) $('mh-form-title').textContent = 'Add Holiday';
  if ($('mh-input-date')) $('mh-input-date').value = `${mhSelectedYear}-01-01`;
}

function startEditHoliday(h) {
  resetHolidayAddForm();
  if ($('mh-form-title')) $('mh-form-title').textContent = 'Edit Holiday';
  if ($('mh-input-id')) $('mh-input-id').value = h.id;
  if ($('mh-input-date')) $('mh-input-date').value = h.date;
  if ($('mh-input-name')) $('mh-input-name').value = h.name;
  if ($('mh-input-type')) $('mh-input-type').value = h.type || 'gazetted';
  if ($('mh-input-repeats')) $('mh-input-repeats').checked = Boolean(h.repeats_yearly);

  $('mh-add-section')?.classList.remove('hidden');
  $('mh-copy-section')?.classList.add('hidden');
  $('mh-paste-section')?.classList.add('hidden');
  $('mh-input-name')?.focus();
}

async function saveHoliday() {
  const id = $('mh-input-id')?.value || null;
  const dateVal = $('mh-input-date')?.value?.trim();
  const nameVal = $('mh-input-name')?.value?.trim();
  const typeVal = $('mh-input-type')?.value || 'gazetted';
  const repeatsVal = Boolean($('mh-input-repeats')?.checked);

  if (!dateVal || !nameVal) {
    alert('Please enter both holiday date and name.');
    return;
  }

  // Verify year matches or prompt
  const yearMatch = dateVal.slice(0, 4);
  if (yearMatch !== String(mhSelectedYear)) {
    if (!confirm(`The date ${dateVal} belongs to year ${yearMatch}, but you are currently viewing ${mhSelectedYear}. Do you want to proceed?`)) {
      return;
    }
  }

  const saveBtn = $('mh-btn-save-holiday');
  if (saveBtn) saveBtn.disabled = true;

  try {
    if (id) {
      const { error } = await sb
        .from('holidays')
        .update({
          holiday_date: dateVal,
          name: nameVal,
          type: typeVal,
          repeats_yearly: repeatsVal
        })
        .eq('id', id);

      if (error) {
        alert('Failed to update holiday: ' + error.message);
        return;
      }
    } else {
      const { error } = await sb
        .from('holidays')
        .insert({
          holiday_date: dateVal,
          name: nameVal,
          type: typeVal,
          repeats_yearly: repeatsVal,
          created_by: currentUser?.id || null
        });

      if (error) {
        if (error.code === '23505') {
          alert(`A holiday with date "${dateVal}" and name "${nameVal}" already exists.`);
        } else {
          alert('Failed to add holiday: ' + error.message);
        }
        return;
      }
    }

    resetHolidayAddForm();
    $('mh-add-section')?.classList.add('hidden');
    await loadAndRenderManageHolidays(mhSelectedYear);
    await refreshHolidayWidgetsAndCalendar();
  } catch (err) {
    console.error('Error saving holiday:', err);
    alert('Error saving holiday: ' + (err?.message || err));
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

async function deleteHoliday(id, name, date) {
  if (!confirm(`Are you sure you want to delete the holiday "${name}" on ${date}?`)) {
    return;
  }

  try {
    const { error } = await sb
      .from('holidays')
      .delete()
      .eq('id', id);

    if (error) {
      alert('Failed to delete holiday: ' + error.message);
      return;
    }

    await loadAndRenderManageHolidays(mhSelectedYear);
    await refreshHolidayWidgetsAndCalendar();
  } catch (err) {
    console.error('Error deleting holiday:', err);
    alert('Error deleting holiday: ' + (err?.message || err));
  }
}

// Copy from previous year
let mhCopyEligibleHolidays = [];
async function previewCopyPreviousYearHolidays() {
  const prevYear = mhSelectedYear - 1;
  const previewBox = $('mh-copy-preview-content');
  const executeBtn = $('mh-btn-execute-copy');
  if (!previewBox) return;

  previewBox.innerHTML = 'Loading recurring holidays from ' + prevYear + '...';

  const prevHolidays = await loadHolidaysForYear(prevYear, true);
  const recurring = prevHolidays.filter(h => h.repeats_yearly);

  if (recurring.length === 0) {
    previewBox.innerHTML = `<div style="color:var(--slate);padding:8px;">No holidays marked <strong>"Repeats yearly"</strong> were found in ${prevYear}.</div>`;
    if (executeBtn) executeBtn.classList.add('hidden');
    return;
  }

  const existingTargetMap = new Set(mhHolidaysList.map(h => `${h.date}:::${h.name}`));
  const toCopy = [];

  let rowsHtml = '';
  recurring.forEach(h => {
    // Generate target date with selected year
    const targetDate = `${mhSelectedYear}-${h.date.slice(5)}`;
    const isDup = existingTargetMap.has(`${targetDate}:::${h.name}`);
    if (!isDup) {
      toCopy.push({
        holiday_date: targetDate,
        name: h.name,
        type: h.type || 'gazetted',
        repeats_yearly: true,
        created_by: currentUser?.id || null
      });
    }

    rowsHtml += `
      <tr>
        <td>${escapeHtml(h.name)}</td>
        <td>${h.date}</td>
        <td><strong>${targetDate}</strong></td>
        <td><span class="hbadge hbadge-${h.type}">${h.type}</span></td>
        <td>${isDup ? '<span style="color:var(--slate);">Skip (Already exists)</span>' : '<span style="color:#10B981;font-weight:600;">Ready to copy</span>'}</td>
      </tr>
    `;
  });

  mhCopyEligibleHolidays = toCopy;

  previewBox.innerHTML = `
    <div style="margin-bottom:8px;font-weight:600;">
      Found ${recurring.length} recurring holiday${recurring.length === 1 ? '' : 's'} in ${prevYear}:
      <span style="color:#10B981;">${toCopy.length} new to copy</span>,
      <span style="color:var(--slate);">${recurring.length - toCopy.length} skipped as duplicates</span>.
    </div>
    <table class="mh-table" style="font-size:12px;">
      <thead>
        <tr><th>Name</th><th>${prevYear} Date</th><th>${mhSelectedYear} Date</th><th>Type</th><th>Status</th></tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;

  if (executeBtn) {
    executeBtn.classList.toggle('hidden', toCopy.length === 0);
  }
}

async function executeCopyPreviousYearHolidays() {
  if (mhCopyEligibleHolidays.length === 0) return;
  const executeBtn = $('mh-btn-execute-copy');
  if (executeBtn) executeBtn.disabled = true;

  try {
    const { error } = await sb
      .from('holidays')
      .insert(mhCopyEligibleHolidays);

    if (error) {
      alert('Failed to copy holidays: ' + error.message);
      return;
    }

    alert(`Successfully copied ${mhCopyEligibleHolidays.length} recurring holidays into ${mhSelectedYear}!`);
    mhCopyEligibleHolidays = [];
    $('mh-copy-section')?.classList.add('hidden');
    await loadAndRenderManageHolidays(mhSelectedYear);
    await refreshHolidayWidgetsAndCalendar();
  } catch (err) {
    console.error('Error copying holidays:', err);
    alert('Error copying holidays: ' + (err?.message || err));
  } finally {
    if (executeBtn) executeBtn.disabled = false;
  }
}

// Paste list import
let mhPastePlan = {
  mode: 'add_only',
  year: 2026,
  toInsert: [],
  toUpdate: [],
  deletedCount: 0
};

function getSelectedPasteMode() {
  const checked = document.querySelector('input[name="mh-paste-mode"]:checked');
  return checked ? checked.value : 'add_only';
}

function validatePasteList() {
  const text = ($('mh-paste-textarea')?.value || '').trim();
  const previewBox = $('mh-paste-preview-box');
  const previewContent = $('mh-paste-preview-content');
  const executeBtn = $('mh-btn-execute-paste');
  const autoRepeats = Boolean($('mh-paste-auto-repeats')?.checked);
  const mode = getSelectedPasteMode();

  if (!text) {
    alert('Please paste at least one line of holiday data.');
    return;
  }

  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const existingByDate = new Map();
  mhHolidaysList.forEach(h => {
    if (!existingByDate.has(h.date)) existingByDate.set(h.date, []);
    existingByDate.get(h.date).push(h);
  });

  const seenInPaste = new Set();
  const toInsert = [];
  const toUpdate = [];
  const previewRows = [];

  const nationalFixedDates = ['01-26', '04-14', '08-15', '10-02', '12-25'];
  let skippedCount = 0;
  let errorsCount = 0;
  let conflictsCount = 0;
  let addedCount = 0;
  let updatedCount = 0;

  const parsedLines = [];

  // 1. Initial syntax and range validation
  lines.forEach((line, idx) => {
    const lineNum = idx + 1;
    const parts = line.split(',').map(p => p.trim());
    const dateStr = parts[0] || '';
    const nameStr = parts[1] || '';
    let typeStr = (parts[2] || 'gazetted').toLowerCase();

    // Map legacy types if any
    if (typeStr === 'public') typeStr = 'gazetted';
    if (!['gazetted', 'restricted', 'company'].includes(typeStr)) {
      typeStr = 'gazetted';
    }

    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(dateStr)) {
      errorsCount++;
      previewRows.push({ line: lineNum, text: line, status: 'Error', note: 'Invalid date format (must be YYYY-MM-DD)' });
      return;
    }

    const [y, m, d] = dateStr.split('-').map(Number);
    if (m < 1 || m > 12 || d < 1 || d > 31) {
      errorsCount++;
      previewRows.push({ line: lineNum, text: line, status: 'Error', note: 'Invalid month/day values' });
      return;
    }

    if (y !== mhSelectedYear) {
      errorsCount++;
      previewRows.push({ line: lineNum, text: line, status: 'Error', note: `Date year (${y}) does not match selected year (${mhSelectedYear})` });
      return;
    }

    if (!nameStr) {
      errorsCount++;
      previewRows.push({ line: lineNum, text: line, status: 'Error', note: 'Missing holiday name' });
      return;
    }

    // Multiple holidays can share a date, but duplicate (date, name) in the pasted list is skipped
    const pasteKey = `${dateStr}:::${nameStr.toLowerCase()}`;
    if (seenInPaste.has(pasteKey)) {
      skippedCount++;
      previewRows.push({ line: lineNum, text: line, status: 'Skip', note: 'Duplicate holiday in pasted list' });
      return;
    }
    seenInPaste.add(pasteKey);

    const isNationalFixed = autoRepeats && nationalFixedDates.includes(dateStr.slice(5));

    parsedLines.push({
      lineNum,
      originalText: line,
      dateStr,
      nameStr,
      typeStr,
      isNationalFixed
    });
  });

  // 2. Mode processing
  if (mode === 'replace_year') {
    parsedLines.forEach(item => {
      addedCount++;
      toInsert.push({
        holiday_date: item.dateStr,
        name: item.nameStr,
        type: item.typeStr,
        repeats_yearly: item.isNationalFixed,
        created_by: currentUser?.id || null
      });
      previewRows.push({
        line: item.lineNum,
        text: `${item.dateStr} | ${item.nameStr} (${item.typeStr})${item.isNationalFixed ? ' [Yearly]' : ''}`,
        status: 'Valid (Add)',
        note: 'Will import after deleting all holidays of this year'
      });
    });
  } else if (mode === 'add_only') {
    parsedLines.forEach(item => {
      const rowsOnDate = existingByDate.get(item.dateStr) || [];
      const exactMatch = rowsOnDate.some(h => h.name.trim().toLowerCase() === item.nameStr.trim().toLowerCase());
      if (exactMatch) {
        skippedCount++;
        previewRows.push({
          line: item.lineNum,
          text: `${item.dateStr} | ${item.nameStr} (${item.typeStr})`,
          status: 'Skip',
          note: `Holiday already exists on ${item.dateStr}`
        });
      } else if (rowsOnDate.length > 0) {
        skippedCount++;
        previewRows.push({
          line: item.lineNum,
          text: `${item.dateStr} | ${item.nameStr} (${item.typeStr})`,
          status: 'Skip',
          note: `Date ${item.dateStr} already has holiday(s) in database (${rowsOnDate.map(h => h.name).join(', ')})`
        });
      } else {
        addedCount++;
        toInsert.push({
          holiday_date: item.dateStr,
          name: item.nameStr,
          type: item.typeStr,
          repeats_yearly: item.isNationalFixed,
          created_by: currentUser?.id || null
        });
        previewRows.push({
          line: item.lineNum,
          text: `${item.dateStr} | ${item.nameStr} (${item.typeStr})${item.isNationalFixed ? ' [Yearly]' : ''}`,
          status: 'Valid (Add)',
          note: 'New holiday to insert'
        });
      }
    });
  } else {
    // mode === 'update_existing'
    // Two-pass resolution:
    // Pass 1: Match on date AND name
    const matchedExistingIds = new Set();
    const unmatchedParsed = [];

    parsedLines.forEach(item => {
      const rowsOnDate = existingByDate.get(item.dateStr) || [];
      const exactMatch = rowsOnDate.find(h => !matchedExistingIds.has(h.id) && h.name.trim().toLowerCase() === item.nameStr.trim().toLowerCase());

      if (exactMatch) {
        matchedExistingIds.add(exactMatch.id);
        const typeChanged = exactMatch.type !== item.typeStr;
        const repeatChanged = Boolean(exactMatch.repeats_yearly) !== Boolean(item.isNationalFixed);

        if (typeChanged || repeatChanged) {
          updatedCount++;
          toUpdate.push({
            id: exactMatch.id,
            name: exactMatch.name,
            type: item.typeStr,
            repeats_yearly: item.isNationalFixed
          });
          previewRows.push({
            line: item.lineNum,
            text: `${item.dateStr} | ${item.nameStr} (${item.typeStr})`,
            status: 'Update',
            note: `Matched on date & name. Update: type=${exactMatch.type}→${item.typeStr}${repeatChanged ? (item.isNationalFixed ? ', yearly=true' : ', yearly=false') : ''}`
          });
        } else {
          skippedCount++;
          previewRows.push({
            line: item.lineNum,
            text: `${item.dateStr} | ${item.nameStr} (${item.typeStr})`,
            status: 'Skip',
            note: 'Already up to date (exact match on date & name)'
          });
        }
      } else {
        unmatchedParsed.push(item);
      }
    });

    // Pass 2: If no exact match on date & name:
    // - If only the name changed for a date that has exactly one row, offer as update.
    // - If a date has several rows, never guess; list it as a conflict for user to resolve.
    // - If date has no rows or all rows already claimed, insert as new.
    unmatchedParsed.forEach(item => {
      const rowsOnDate = existingByDate.get(item.dateStr) || [];
      const availableRows = rowsOnDate.filter(h => !matchedExistingIds.has(h.id));

      if (rowsOnDate.length === 0) {
        addedCount++;
        toInsert.push({
          holiday_date: item.dateStr,
          name: item.nameStr,
          type: item.typeStr,
          repeats_yearly: item.isNationalFixed,
          created_by: currentUser?.id || null
        });
        previewRows.push({
          line: item.lineNum,
          text: `${item.dateStr} | ${item.nameStr} (${item.typeStr})${item.isNationalFixed ? ' [Yearly]' : ''}`,
          status: 'Valid (Add)',
          note: 'New holiday to insert'
        });
      } else if (rowsOnDate.length === 1 && availableRows.length === 1) {
        const existingRow = availableRows[0];
        matchedExistingIds.add(existingRow.id);
        updatedCount++;
        toUpdate.push({
          id: existingRow.id,
          name: item.nameStr,
          type: item.typeStr,
          repeats_yearly: item.isNationalFixed
        });
        previewRows.push({
          line: item.lineNum,
          text: `${item.dateStr} | ${item.nameStr} (${item.typeStr})`,
          status: 'Update',
          note: `Single row on date - rename: "${existingRow.name}" (${existingRow.type}) → "${item.nameStr}" (${item.typeStr})`
        });
      } else if (rowsOnDate.length > 1) {
        conflictsCount++;
        previewRows.push({
          line: item.lineNum,
          text: `${item.dateStr} | ${item.nameStr} (${item.typeStr})`,
          status: 'Conflict',
          note: `⚠️ Conflict: Date has ${rowsOnDate.length} existing holidays (${rowsOnDate.map(h => `"${h.name}"`).join(', ')}). Cannot auto-match changed name. Resolve manually.`
        });
      } else {
        // Row on date already claimed by Pass 1, so this is an additional holiday
        addedCount++;
        toInsert.push({
          holiday_date: item.dateStr,
          name: item.nameStr,
          type: item.typeStr,
          repeats_yearly: item.isNationalFixed,
          created_by: currentUser?.id || null
        });
        previewRows.push({
          line: item.lineNum,
          text: `${item.dateStr} | ${item.nameStr} (${item.typeStr})${item.isNationalFixed ? ' [Yearly]' : ''}`,
          status: 'Valid (Add)',
          note: `Additional holiday on ${item.dateStr} to insert`
        });
      }
    });
  }

  // Sort preview rows by original line number
  previewRows.sort((a, b) => a.line - b.line);

  const deletedCount = mode === 'replace_year' ? mhHolidaysList.length : 0;

  mhPastePlan = {
    mode,
    year: mhSelectedYear,
    toInsert,
    toUpdate,
    deletedCount
  };

  const modeLabels = {
    add_only: 'Add new only',
    update_existing: 'Update existing (match date & name)',
    replace_year: 'Replace this year'
  };

  if (previewBox && previewContent) {
    previewBox.classList.remove('hidden');

    const conflictAlertHtml = conflictsCount > 0
      ? `<div style="padding:8px 12px;margin-bottom:12px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);border-radius:6px;color:#F59E0B;font-size:12px;">
           ⚠️ <strong>${conflictsCount} conflict(s) detected:</strong> Dates with several existing holidays cannot be auto-renamed. Please edit the pasted list to match exact holiday names or resolve the dates before importing.
         </div>`
      : '';

    previewContent.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px;padding:10px 14px;background:rgba(255,255,255,0.04);border:1px solid var(--border-color);border-radius:6px;font-size:12.5px;align-items:center;">
        <div>Mode: <strong style="color:var(--primary,#7C3AED);">${modeLabels[mode]}</strong></div>
        <div>➕ Added: <strong style="color:#10B981;">${addedCount}</strong></div>
        <div>🔄 Updated: <strong style="color:#3B82F6;">${updatedCount}</strong></div>
        <div>🗑️ Deleted: <strong style="color:#EF4444;">${deletedCount}</strong></div>
        <div>⏭️ Skipped: <strong style="color:var(--slate);">${skippedCount}</strong></div>
        ${conflictsCount > 0 ? `<div>⚠️ Conflicts: <strong style="color:#F59E0B;">${conflictsCount}</strong></div>` : ''}
        <div>❌ Errors: <strong style="color:#DC2626;">${errorsCount}</strong></div>
      </div>
      ${conflictAlertHtml}
      <table class="mh-table" style="font-size:12px;">
        <thead><tr><th>Line</th><th>Content</th><th>Status</th><th>Note</th></tr></thead>
        <tbody>
          ${previewRows.map(r => {
            let statusBadge = '';
            if (r.status.startsWith('Valid')) {
              statusBadge = '<span style="color:#10B981;font-weight:700;">✓ Add</span>';
            } else if (r.status === 'Update') {
              statusBadge = '<span style="color:#3B82F6;font-weight:700;">🔄 Update</span>';
            } else if (r.status === 'Skip') {
              statusBadge = '<span style="color:var(--slate);font-weight:600;">Skip</span>';
            } else if (r.status === 'Conflict') {
              statusBadge = '<span style="color:#F59E0B;font-weight:700;">⚠️ Conflict</span>';
            } else {
              statusBadge = '<span style="color:#DC2626;font-weight:700;">❌ Error</span>';
            }
            return `
              <tr>
                <td>${r.line}</td>
                <td style="font-family:monospace;">${escapeHtml(r.text)}</td>
                <td>${statusBadge}</td>
                <td style="color:var(--slate);">${escapeHtml(r.note || '')}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    `;
  }

  const hasExecutableChanges = (mode === 'replace_year' && (toInsert.length > 0 || deletedCount > 0)) ||
    (toInsert.length > 0 || toUpdate.length > 0);

  if (executeBtn) {
    executeBtn.classList.toggle('hidden', !hasExecutableChanges || conflictsCount > 0);
  }
}

async function executePasteImport() {
  const { mode, year, toInsert, toUpdate, deletedCount } = mhPastePlan;
  if (!currentUser || currentProfile?.role !== 'boss') return;

  let confirmMsg = '';
  if (mode === 'replace_year') {
    confirmMsg = `WARNING: Are you sure you want to REPLACE all holidays for ${year}?\n\n• ${deletedCount} existing holidays will be DELETED\n• ${toInsert.length} new holidays will be imported\n\nProceed?`;
  } else if (mode === 'update_existing') {
    confirmMsg = `Confirm holiday import for ${year}:\n\n• ${toInsert.length} to add\n• ${toUpdate.length} to update\n\nProceed?`;
  } else {
    confirmMsg = `Confirm holiday import for ${year}:\n\n• ${toInsert.length} new holidays to add\n\nProceed?`;
  }

  if (!confirm(confirmMsg)) return;

  const executeBtn = $('mh-btn-execute-paste');
  if (executeBtn) executeBtn.disabled = true;

  try {
    if (mode === 'replace_year') {
      const { error: delErr } = await sb
        .from('holidays')
        .delete()
        .gte('holiday_date', `${year}-01-01`)
        .lte('holiday_date', `${year}-12-31`);

      if (delErr) throw delErr;

      if (toInsert.length > 0) {
        const { error: insErr } = await sb
          .from('holidays')
          .insert(toInsert);
        if (insErr) throw insErr;
      }

      alert(`Successfully replaced holidays for ${year} (${toInsert.length} imported)!`);
    } else if (mode === 'update_existing') {
      for (const item of toUpdate) {
        const { error: upErr } = await sb
          .from('holidays')
          .update({
            name: item.name,
            type: item.type,
            repeats_yearly: item.repeats_yearly
          })
          .eq('id', item.id);
        if (upErr) throw upErr;
      }

      if (toInsert.length > 0) {
        const { error: insErr } = await sb
          .from('holidays')
          .insert(toInsert);
        if (insErr) throw insErr;
      }

      alert(`Successfully updated ${toUpdate.length} and added ${toInsert.length} holidays for ${year}!`);
    } else {
      // mode === 'add_only'
      if (toInsert.length > 0) {
        const { error: insErr } = await sb
          .from('holidays')
          .insert(toInsert);
        if (insErr) throw insErr;
      }
      alert(`Successfully added ${toInsert.length} holidays for ${year}!`);
    }

    mhPastePlan = { mode: 'add_only', year: mhSelectedYear, toInsert: [], toUpdate: [], deletedCount: 0 };
    if ($('mh-paste-textarea')) $('mh-paste-textarea').value = '';
    $('mh-paste-section')?.classList.add('hidden');
    $('mh-paste-preview-box')?.classList.add('hidden');
    await loadAndRenderManageHolidays(mhSelectedYear);
    await refreshHolidayWidgetsAndCalendar();
  } catch (err) {
    console.error('Error importing holidays:', err);
    alert('Error importing holidays: ' + (err?.message || err));
  } finally {
    if (executeBtn) executeBtn.disabled = false;
  }
}

async function deleteAllHolidaysOfYear() {
  if (!currentUser || currentProfile?.role !== 'boss') return;
  const count = mhHolidaysList.length;
  if (count === 0) {
    alert(`There are no holidays recorded for ${mhSelectedYear}.`);
    return;
  }

  const confirmed = confirm(
    `DANGER: Are you sure you want to delete ALL ${count} holidays for the year ${mhSelectedYear}?\n\nThis cannot be undone!`
  );
  if (!confirmed) return;

  const btn = $('mh-btn-delete-year');
  if (btn) btn.disabled = true;

  try {
    const { error } = await sb
      .from('holidays')
      .delete()
      .gte('holiday_date', `${mhSelectedYear}-01-01`)
      .lte('holiday_date', `${mhSelectedYear}-12-31`);

    if (error) {
      alert('Failed to delete holidays: ' + error.message);
      return;
    }

    alert(`Successfully deleted all ${count} holidays for ${mhSelectedYear}.`);
    await loadAndRenderManageHolidays(mhSelectedYear);
    await refreshHolidayWidgetsAndCalendar();
  } catch (err) {
    console.error('Error deleting all holidays of year:', err);
    alert('Error deleting holidays: ' + (err?.message || err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function refreshHolidayWidgetsAndCalendar() {
  await renderHolidayWidget();
  if (currentAppPage === 'calendar') {
    await renderCalendarPage();
  }
}

function initManageHolidays() {
  // Year selector in modal
  $('mh-year-select')?.addEventListener('change', async (e) => {
    mhSelectedYear = Number(e.target.value);
    await loadAndRenderManageHolidays(mhSelectedYear);
  });

  // Close buttons
  $('mh-close-btn')?.addEventListener('click', closeManageHolidaysModal);
  $('mh-footer-close-btn')?.addEventListener('click', closeManageHolidaysModal);

  // Backdrop click to close
  $('manage-holidays-modal')?.addEventListener('click', (e) => {
    if (e.target === $('manage-holidays-modal')) {
      closeManageHolidaysModal();
    }
  });

  // Toolbar toggles
  $('mh-btn-toggle-add')?.addEventListener('click', () => {
    const section = $('mh-add-section');
    if (!section) return;
    const isHidden = section.classList.contains('hidden');
    $('mh-copy-section')?.classList.add('hidden');
    $('mh-paste-section')?.classList.add('hidden');
    if (isHidden) {
      resetHolidayAddForm();
      section.classList.remove('hidden');
    } else {
      section.classList.add('hidden');
    }
  });

  $('mh-btn-toggle-copy')?.addEventListener('click', () => {
    const section = $('mh-copy-section');
    if (!section) return;
    const isHidden = section.classList.contains('hidden');
    $('mh-add-section')?.classList.add('hidden');
    $('mh-paste-section')?.classList.add('hidden');
    if (isHidden) {
      section.classList.remove('hidden');
      previewCopyPreviousYearHolidays();
    } else {
      section.classList.add('hidden');
    }
  });

  $('mh-btn-toggle-paste')?.addEventListener('click', () => {
    const section = $('mh-paste-section');
    if (!section) return;
    const isHidden = section.classList.contains('hidden');
    $('mh-add-section')?.classList.add('hidden');
    $('mh-copy-section')?.classList.add('hidden');
    if (isHidden) {
      section.classList.remove('hidden');
    } else {
      section.classList.add('hidden');
    }
  });

  // Form cancel / save
  $('mh-btn-cancel-add')?.addEventListener('click', () => {
    $('mh-add-section')?.classList.add('hidden');
    resetHolidayAddForm();
  });
  $('mh-btn-save-holiday')?.addEventListener('click', saveHoliday);

  // Copy buttons
  $('mh-btn-cancel-copy')?.addEventListener('click', () => {
    $('mh-copy-section')?.classList.add('hidden');
  });
  $('mh-btn-preview-copy')?.addEventListener('click', previewCopyPreviousYearHolidays);
  $('mh-btn-execute-copy')?.addEventListener('click', executeCopyPreviousYearHolidays);

  // Paste buttons
  $('mh-btn-cancel-paste')?.addEventListener('click', () => {
    $('mh-paste-section')?.classList.add('hidden');
  });
  $('mh-btn-validate-paste')?.addEventListener('click', validatePasteList);
  $('mh-btn-execute-paste')?.addEventListener('click', executePasteImport);

  // Delete all holidays of year button
  $('mh-btn-delete-year')?.addEventListener('click', deleteAllHolidaysOfYear);

  // Paste mode change listener to re-validate if preview is currently visible
  document.querySelectorAll('input[name="mh-paste-mode"]').forEach(radio => {
    radio.addEventListener('change', () => {
      if (!$('mh-paste-preview-box')?.classList.contains('hidden')) {
        validatePasteList();
      }
    });
  });

  // Search & filter
  $('mh-search-input')?.addEventListener('input', renderManageHolidaysTable);
  $('mh-filter-type')?.addEventListener('change', renderManageHolidaysTable);
}

// =========================================================
// PUSH NOTIFICATIONS (real OS/browser push, works even when the tab
// is closed — separate from the in-app realtime bell above)
// =========================================================
const VAPID_PUBLIC_KEY = 'BKle4evP6tzv417Bo9ymeWGi24RQwm2o3sUCSCqXZngCTj1QjQ1_W79ii9KegLBxsI_l0-EOPSUKklDrjxwEevQ';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map(c => c.charCodeAt(0)));
}

function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window;
}

let currentDeviceToken = null;
try {
  currentDeviceToken = localStorage.getItem('fcm_device_token') || null;
} catch (e) {}
let nativePushListenersAttached = false;
let pendingNotificationTaskId = null;
let pendingNotificationNoticeId = null;
let pendingNotificationSurveyId = null;
let pendingNotificationType = null;

function isNativeApp() {
  return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
}

function showPushToast(message) {
  try {
    const toast = document.createElement('div');
    toast.textContent = message;
    toast.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:rgba(239,68,68,0.95);color:#fff;padding:10px 20px;border-radius:24px;font-size:14px;font-weight:600;z-index:99999;box-shadow:0 4px 16px rgba(0,0,0,0.3);max-width:90%;text-align:center;pointer-events:none;';
    document.body.appendChild(toast);
    setTimeout(() => {
      try { toast.remove(); } catch (e) {}
    }, 3500);
  } catch (e) {}
}

async function sendTokenToDatabase(tokenVal) {
  if (!tokenVal || !currentUser) return;
  try {
    const { error } = await sb.rpc('register_device_token', {
      p_token: tokenVal,
      p_platform: 'android'
    });
    if (error) {
      console.error('❌ Failed to register FCM device token via register_device_token RPC:', error.message || error);
      showPushToast('Push notification registration failed: ' + (error.message || 'Database error'));
    } else {
      console.log('✅ FCM device token registered successfully via register_device_token RPC');
    }
  } catch (err) {
    console.error('❌ Error calling register_device_token RPC:', err?.message || err);
    showPushToast('Push notification registration error: ' + (err?.message || 'Unexpected error'));
  }
}

function setupNativePushListeners() {
  if (nativePushListenersAttached) return;
  const Push = window.Capacitor?.Plugins?.PushNotifications;
  if (!Push) return;
  nativePushListenersAttached = true;

  // On registration / token refresh: register device token via RPC
  Push.addListener('registration', async (token) => {
    const tokenVal = token?.value || token;
    if (!tokenVal || typeof tokenVal !== 'string') return;
    currentDeviceToken = tokenVal;
    try {
      localStorage.setItem('fcm_device_token', tokenVal);
    } catch (e) {}

    await sendTokenToDatabase(tokenVal);
    updatePushButtonState();
  });

  Push.addListener('registrationError', (err) => {
    console.error('❌ Native push registration error:', err);
    showPushToast('Push registration error: ' + (err?.error || err?.message || 'Registration failed'));
    updatePushButtonState();
  });

  // App is open: do not show duplicate banner; Realtime bell handles it
  Push.addListener('pushNotificationReceived', (notification) => {
    if (currentUser) {
      loadNotifications();
    }
  });

  // User tapped notification: open full task detail view, announcement, survey, or dashboard
  Push.addListener('pushNotificationActionPerformed', (action) => {
    const data = action?.notification?.data || {};
    const taskId = data.task_id || data.taskId || null;
    const noticeId = data.notice_id || data.noticeId || null;
    const surveyId = data.survey_id || data.surveyId || null;
    const notifType = data.type || null;

    if (currentUser && currentProfile) {
      if (surveyId && typeof openSurveyFromNotification === 'function') {
        openSurveyFromNotification(surveyId);
      } else if (notifType === 'meeting_reminder' || notifType === 'announcement' || (noticeId && !taskId)) {
        highlightAnnouncement(noticeId);
      } else if (taskId) {
        openTaskDetail(taskId, { source: 'notification' });
      } else {
        showPage('dashboard');
      }
    } else {
      pendingNotificationTaskId = taskId || null;
      pendingNotificationNoticeId = noticeId || null;
      pendingNotificationSurveyId = surveyId || null;
      pendingNotificationType = notifType || null;
    }
  });
}

async function registerNativePush() {
  if (!isNativeApp()) return false;
  const Push = window.Capacitor?.Plugins?.PushNotifications;
  if (!Push) return false;

  setupNativePushListeners();

  try {
    let perm = await Push.checkPermissions();
    if (perm?.receive === 'prompt' || perm?.receive === 'prompt-with-rationale') {
      perm = await Push.requestPermissions();
    }
    if (perm?.receive !== 'granted') {
      console.warn('Native push permission not granted:', perm?.receive);
      return false;
    }
    await Push.register();
    if (currentDeviceToken) {
      await sendTokenToDatabase(currentDeviceToken);
    }
    return true;
  } catch (err) {
    console.error('❌ Error during native push registration:', err);
    showPushToast('Push registration error: ' + (err?.message || 'Failed to register'));
    return false;
  }
}

async function unregisterNativePush() {
  const token = currentDeviceToken || (function() {
    try { return localStorage.getItem('fcm_device_token'); } catch (e) { return null; }
  })();

  if (token && currentUser) {
    try {
      await sb.from('device_tokens').delete().eq('token', token);
    } catch (err) {
      console.warn('Error deleting device token:', err);
    }
  }
  currentDeviceToken = null;
  try {
    localStorage.removeItem('fcm_device_token');
  } catch (e) {}
  updatePushButtonState();
}

async function cleanupBrowserPushOnLogout() {
  if (!pushSupported()) return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) return;
    const sub = await reg.pushManager?.getSubscription();
    if (!sub) return;
    const endpoint = sub.endpoint;
    if (endpoint && currentUser) {
      const { error } = await sb.from('push_subscriptions').delete().eq('endpoint', endpoint);
      if (error) {
        console.warn('Error deleting push subscription on logout:', error.message);
      }
    }
    await sub.unsubscribe();
  } catch (e) {
    console.warn('Error during browser push logout cleanup:', e?.message || e);
  }
}

async function cleanupPushOnLogout() {
  if (isNativeApp()) {
    await withTimeout(unregisterNativePush(), 3000);
  } else {
    await withTimeout(cleanupBrowserPushOnLogout(), 3000);
  }
}

async function sendTestPushNotification() {
  if (!currentUser) return;
  const btn = $('settings-test-notif-btn');
  const origText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Sending...';
  }

  try {
    const { error } = await sb.from('notifications').insert({
      user_id: currentUser.id,
      type: 'task_assigned', // Valid existing type matching CHECK constraints
      title: 'Test notification',
      message: 'Native push notifications are active on this device!'
    });
    if (error) {
      alert('Could not send test notification: ' + error.message);
    } else {
      if (btn) btn.textContent = '✅ Sent!';
      setTimeout(() => {
        if (btn) {
          btn.textContent = origText;
          btn.disabled = false;
        }
      }, 2500);
      return;
    }
  } catch (err) {
    alert('Error sending test notification: ' + (err?.message || err));
  }
  if (btn) {
    btn.textContent = origText;
    btn.disabled = false;
  }
}

async function registerServiceWorker() {
  if (!pushSupported()) return null;
  try {
    return await navigator.serviceWorker.register('sw.js?v=8');
  } catch (e) {
    console.warn('Service worker registration failed (this is fine if you have not set up sw.js yet):', e.message);
    return null;
  }
}

async function getExistingPushSubscription() {
  if (!pushSupported()) return null;
  try {
    // getRegistration() resolves immediately either way — unlike
    // navigator.serviceWorker.ready, which NEVER resolves if no service
    // worker has successfully registered (e.g. sw.js isn't uploaded yet),
    // and previously froze the whole dashboard behind it.
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch (e) {
    return null;
  }
}

async function enablePushNotifications() {
  if (!pushSupported()) {
    alert("This browser doesn't support push notifications.");
    return false;
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    alert('Notifications were not allowed — you can enable them later in your browser/site settings.');
    return false;
  }

  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) {
    alert("Push setup isn't ready yet on this site (sw.js may not be uploaded, or the Edge Function hasn't been deployed). See PUSH_SETUP.md.");
    return false;
  }
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    });
  }

  const json = sub.toJSON();
  const { error } = await sb.rpc('register_push_subscription', {
    p_endpoint: json.endpoint,
    p_p256dh: json.keys?.p256dh,
    p_auth: json.keys?.auth
  });

  if (error) {
    console.error('Could not save push subscription via RPC (has supabase-migration-v12.sql been run?):', error.message);
    return false;
  }
  return true;
}

async function updatePushButtonState() {
  const btn = $('notif-push-btn');
  const setBtn = $('settings-push-btn');
  const setCard = $('set-notif-card');
  const setTitle = $('set-notif-title');
  const setDesc = $('set-notif-desc');
  const setCardSub = $('set-notif-card-sub');

  if (isNativeApp()) {
    // Native Android mode
    if (setCard) setCard.classList.remove('hidden');
    if (btn) btn.classList.add('hidden');
    if (setCardSub) setCardSub.textContent = 'Android push notification settings';
    if (setTitle) setTitle.textContent = 'Push notifications on this device';

    const isEnabled = Boolean(currentDeviceToken);

    if (setBtn) {
      if (isEnabled) {
        setBtn.textContent = '🔔 Push notifications: On';
        setBtn.classList.add('enabled');
      } else {
        setBtn.textContent = '🔕 Push notifications: Off';
        setBtn.classList.remove('enabled');
      }
    }
    if (setDesc) {
      setDesc.textContent = isEnabled
        ? 'Active on this device (FCM). Tap to turn Off.'
        : 'Currently disabled on this device. Tap to turn On.';
    }
    return;
  }

  // Web Browser mode
  if (!pushSupported()) {
    if (btn) btn.classList.add('hidden');
    if (setCard) setCard.classList.add('hidden');
    return;
  }
  if (setCard) setCard.classList.remove('hidden');
  if (setCardSub) setCardSub.textContent = 'Browser push notification settings';
  if (setTitle) setTitle.textContent = 'Push Notifications';

  const sub = await getExistingPushSubscription();
  const isEnabled = Boolean(sub && Notification.permission === 'granted');

  [btn, setBtn].forEach(el => {
    if (!el) return;
    if (isEnabled) {
      el.textContent = '🔔 Push notifications on';
      el.classList.add('enabled');
    } else {
      el.textContent = '🔕 Enable push notifications';
      el.classList.remove('enabled');
    }
  });

  if (setDesc) {
    setDesc.textContent = isEnabled
      ? 'Push notifications are currently active on this device.'
      : 'Get alerts for task assignments and comments.';
  }
}

// wraps push setup with both a try/catch AND a hard timeout — belt and
// braces so a browser quirk here can never again freeze the dashboard
function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms))
  ]);
}

async function syncBrowserPushOnLogin() {
  if (isNativeApp() || !pushSupported()) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) return;
    let sub = await reg.pushManager?.getSubscription();
    if (!sub && typeof VAPID_PUBLIC_KEY !== 'undefined' && VAPID_PUBLIC_KEY) {
      try {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
        });
      } catch (subErr) {
        // stay silent if subscribing fails
      }
    }
    if (!sub) return;
    const json = sub.toJSON();
    if (!json?.endpoint || !json?.keys) return;
    const { error } = await sb.rpc('register_push_subscription', {
      p_endpoint: json.endpoint,
      p_p256dh: json.keys.p256dh,
      p_auth: json.keys.auth
    });
    if (error) {
      console.warn('Could not re-sync browser push subscription on login:', error.message);
    } else {
      console.log('Browser push subscription re-synced for current user');
    }
  } catch (e) {
    console.warn('Error syncing browser push subscription on login:', e?.message || e);
  }
}

async function initPushNotifications() {
  try {
    if (isNativeApp()) {
      // Native Android FCM Push
      setupNativePushListeners();
      await withTimeout(registerNativePush(), 4000);
      await withTimeout(updatePushButtonState(), 4000);
    } else {
      // Browser Web Push
      await withTimeout(registerServiceWorker(), 4000);
      await withTimeout(syncBrowserPushOnLogin(), 4000);
      await withTimeout(updatePushButtonState(), 4000);
    }
  } catch (e) {
    console.warn('Push notification setup skipped:', e?.message || e);
  }
}


let cachedBossId = null;
let cachedBossName = null;
async function getBossId() {
  if (cachedBossId) return cachedBossId;
  const { data } = await sb.from('profiles').select('id, full_name').eq('role', 'boss').limit(1).maybeSingle();
  cachedBossId = data?.id || null;
  cachedBossName = data?.full_name || 'Boss';
  return cachedBossId;
}

async function createNotification(userId, type, title, message, taskId) {
  if (!userId) return;
  const { error } = await sb.from('notifications').insert({
    user_id: userId, type, title, message: message || null, task_id: taskId || null
  });
  if (error) console.error('Could not create notification (has supabase-migration-v7.sql been run?):', error.message);
}

async function notifyBoss(type, title, message, taskId) {
  const bossId = await getBossId();
  if (bossId) await createNotification(bossId, type, title, message, taskId);
}

let notificationsCache = [];
let notifRealtimeChannel = null;
let notifActiveTab = 'unread'; // 'unread' | 'all'
let notifDisplayLimit = 50;

async function autoCleanupOldNotifications() {
  if (!currentUser) return;
  try {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 30);
    const cutoffIso = cutoffDate.toISOString();
    // Delete only current user's notifications older than 30 days
    await sb
      .from('notifications')
      .delete()
      .eq('user_id', currentUser.id)
      .lt('created_at', cutoffIso);
  } catch (err) {
    console.warn('Auto-cleanup of old notifications skipped:', err?.message || err);
  }
}

async function loadNotifications(limit = notifDisplayLimit) {
  if (!currentUser) return;
  const fetchLimit = Math.max(limit, notifDisplayLimit, 50);
  const { data, error } = await sb
    .from('notifications')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false })
    .limit(fetchLimit);
  if (error) {
    console.error('Could not load notifications (has supabase-migration-v7.sql been run?):', error.message);
    return;
  }
  notificationsCache = data || [];
  renderNotificationBell();
}

const NOTIF_ICON = {
  task_assigned: '🔴', task_reassigned: '🔄', task_accepted: '🟢', task_started: '🟡', task_completed: '🟢',
  comment: '💬', deadline_tomorrow: '🟡', overdue: '⚠️', employee_added: '🔵',
  announcement: '📢', meeting_reminder: '📅',
  survey_assigned: '📊', survey_reminder: '⏰'
};

function timeAgo(dateStr) {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(dateStr.slice(0, 10));
}

function getNotificationDayGroup(dateStr) {
  const d = new Date(dateStr);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  const isSameDay = (d1, d2) =>
    d1.getFullYear() === d2.getFullYear() &&
    d1.getMonth() === d2.getMonth() &&
    d1.getDate() === d2.getDate();

  if (isSameDay(d, today)) return 'Today';
  if (isSameDay(d, yesterday)) return 'Yesterday';
  return formatDate(dateStr.slice(0, 10));
}

function renderNotificationBell() {
  const badge = $('notif-badge');
  const list = $('notif-list');
  const unreadTabCount = $('notif-tab-unread-count');
  const footer = $('notif-footer');
  if (!badge || !list) return;

  const unreadCount = notificationsCache.filter(n => !n.read).length;

  // Bell badge: up to 99, 99+ above that, hidden on 0
  if (unreadCount === 0) {
    badge.textContent = '0';
    badge.classList.add('hidden');
  } else if (unreadCount > 99) {
    badge.textContent = '99+';
    badge.classList.remove('hidden');
  } else {
    badge.textContent = String(unreadCount);
    badge.classList.remove('hidden');
  }

  // Update tab indicator count
  if (unreadTabCount) {
    unreadTabCount.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
    unreadTabCount.style.display = unreadCount > 0 ? 'inline-block' : 'none';
  }

  // Filter based on active tab
  let filtered = notificationsCache;
  if (notifActiveTab === 'unread') {
    filtered = filtered.filter(n => !n.read);
  }

  // Limit items shown according to pagination
  const visibleItems = filtered.slice(0, notifDisplayLimit);

  if (footer) {
    footer.classList.toggle('hidden', filtered.length <= notifDisplayLimit);
  }

  if (visibleItems.length === 0) {
    const emptyMsg = notifActiveTab === 'unread' ? 'No unread notifications.' : 'No notifications yet.';
    list.innerHTML = `<p class="notif-empty">${emptyMsg}</p>`;
    return;
  }

  // Group visible items by day
  const groups = [];
  const map = new Map();
  visibleItems.forEach(item => {
    const groupName = getNotificationDayGroup(item.created_at);
    if (!map.has(groupName)) {
      const g = { label: groupName, items: [] };
      map.set(groupName, g);
      groups.push(g);
    }
    map.get(groupName).items.push(item);
  });

  list.innerHTML = groups.map(g => `
    <div class="notif-day-group">
      <div class="notif-day-header">${escapeHtml(g.label)}</div>
      <div class="notif-day-items">
        ${g.items.map(n => `
          <div class="notif-row ${n.read ? '' : 'unread'}" data-notif-id="${n.id}" data-task-id="${n.task_id || ''}" data-notice-id="${n.notice_id || ''}" data-survey-id="${n.survey_id || ''}" data-notif-type="${n.type || ''}" role="button" tabindex="0">
            <span class="notif-icon">${NOTIF_ICON[n.type] || '🔔'}</span>
            <div class="notif-info">
              <div class="notif-title">${escapeHtml(n.title)}</div>
              ${n.message ? `<div class="notif-message">${escapeHtml(n.message)}</div>` : ''}
              <div class="notif-time">${timeAgo(n.created_at)}</div>
            </div>
            <button type="button" class="notif-delete-btn" data-delete-id="${n.id}" title="Delete notification" aria-label="Delete notification">×</button>
          </div>
        `).join('')}
      </div>
    </div>
  `).join('');

  // Attach item tap listeners
  list.querySelectorAll('.notif-row').forEach(row => {
    row.addEventListener('click', async (e) => {
      // Don't trigger row click if delete button was tapped
      if (e.target.closest('.notif-delete-btn')) return;

      const id = row.dataset.notifId;
      const taskId = row.dataset.taskId;
      const noticeId = row.dataset.noticeId;
      const surveyId = row.dataset.surveyId;
      const notifType = row.dataset.notifType;
      const n = notificationsCache.find(x => x.id === id);
      if (n && !n.read) {
        n.read = true;
        renderNotificationBell();
        await sb.from('notifications').update({ read: true }).eq('id', id);
      }
      $('notif-panel')?.classList.add('hidden');
      if (surveyId && typeof openSurveyFromNotification === 'function') {
        openSurveyFromNotification(surveyId);
      } else if (notifType === 'meeting_reminder' || notifType === 'announcement' || (noticeId && !taskId)) {
        highlightAnnouncement(noticeId);
      } else if (taskId) {
        openTaskDetail(taskId, { source: 'notification' });
      }
    });
  });

  // Attach individual delete listeners
  list.querySelectorAll('.notif-delete-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.deleteId;
      if (!id) return;
      notificationsCache = notificationsCache.filter(x => x.id !== id);
      renderNotificationBell();
      await sb.from('notifications').delete().eq('id', id).eq('user_id', currentUser.id);
    });
  });
}

function initNotificationBell() {
  const bellBtn = $('notif-bell-btn');
  const panel = $('notif-panel');
  const markAllBtn = $('notif-mark-all-read');
  const clearAllBtn = $('notif-clear-all');
  const tabUnread = $('notif-tab-unread');
  const tabAll = $('notif-tab-all');
  const loadMoreBtn = $('notif-load-more-btn');

  bellBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    panel?.classList.toggle('hidden');
  });

  document.addEventListener('click', (e) => {
    const wrap = document.querySelector('.notif-bell-wrap');
    if (wrap && !wrap.contains(e.target)) panel?.classList.add('hidden');
  });

  tabUnread?.addEventListener('click', () => {
    notifActiveTab = 'unread';
    tabUnread.classList.add('active');
    tabUnread.setAttribute('aria-selected', 'true');
    tabAll?.classList.remove('active');
    tabAll?.setAttribute('aria-selected', 'false');
    renderNotificationBell();
  });

  tabAll?.addEventListener('click', () => {
    notifActiveTab = 'all';
    tabAll.classList.add('active');
    tabAll.setAttribute('aria-selected', 'true');
    tabUnread?.classList.remove('active');
    tabUnread?.setAttribute('aria-selected', 'false');
    renderNotificationBell();
  });

  markAllBtn?.addEventListener('click', async (e) => {
    e.stopPropagation();
    const unreadIds = notificationsCache.filter(n => !n.read).map(n => n.id);
    if (unreadIds.length === 0) return;
    notificationsCache.forEach(n => { n.read = true; });
    renderNotificationBell();
    await sb.from('notifications').update({ read: true }).in('id', unreadIds).eq('user_id', currentUser.id);
  });

  clearAllBtn?.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!currentUser || notificationsCache.length === 0) return;
    const confirmed = confirm('Clear all notifications? This cannot be undone.');
    if (!confirmed) return;
    notificationsCache = [];
    renderNotificationBell();
    await sb.from('notifications').delete().eq('user_id', currentUser.id);
  });

  loadMoreBtn?.addEventListener('click', async (e) => {
    e.stopPropagation();
    notifDisplayLimit += 50;
    await loadNotifications(notifDisplayLimit);
  });
}

initNotificationBell();

['notif-push-btn', 'settings-push-btn'].forEach(id => {
  const btn = $(id);
  if (btn) {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      btn.disabled = true;
      btn.textContent = 'Updating...';
      try {
        if (isNativeApp()) {
          if (currentDeviceToken) {
            await unregisterNativePush();
          } else {
            await registerNativePush();
          }
        } else {
          await enablePushNotifications();
        }
        await updatePushButtonState();
      } catch (err) {
        console.warn('Error toggling push notifications:', err);
      } finally {
        btn.disabled = false;
      }
    });
  }
});

function startNotificationRealtime() {
  stopNotificationRealtime();
  notifRealtimeChannel = sb.channel('notifications-' + currentUser.id)
    .on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'notifications',
      filter: `user_id=eq.${currentUser.id}`
    }, (payload) => {
      notificationsCache.unshift(payload.new);
      renderNotificationBell();
      loadRecentActivityFeed();
    })
    .subscribe();
}
function stopNotificationRealtime() {
  if (notifRealtimeChannel) { sb.removeChannel(notifRealtimeChannel); notifRealtimeChannel = null; }
}

// deadline-tomorrow / overdue alerts — generated on load since there's no
// server-side cron available; each fires at most once per task
async function checkDeadlineNotifications() {
  if (!currentUser || currentProfile?.role !== 'employee') return;

  const tomorrow = toDateStr(addDays(new Date(), 1));
  const myOpenTasks = allTasksCache.filter(t => t.assigned_to === currentUser.id && t.status !== 'complete');

  for (const t of myOpenTasks) {
    if (t.deadline === tomorrow) {
      const exists = notificationsCache.some(n => n.task_id === t.id && n.type === 'deadline_tomorrow');
      if (!exists) await createNotification(currentUser.id, 'deadline_tomorrow', 'Deadline tomorrow', `"${t.title}" is due tomorrow`, t.id);
    } else if (isOverdue(t)) {
      const exists = notificationsCache.some(n => n.task_id === t.id && n.type === 'overdue');
      if (!exists) await createNotification(currentUser.id, 'overdue', 'Task overdue', `"${t.title}" is now overdue`, t.id);
    }
  }
}

// =========================================================
// APP SHELL — sidebar navigation + page switching (Batch 1)
// =========================================================
const SIDEBAR_NAV = {
  boss: [
    { page: 'dashboard', label: 'Dashboard', icon: '🏠' },
    { page: 'tasks', label: 'Tasks', icon: '📋' },
    { page: 'employees', label: 'Employees', icon: '👥' },
    { page: 'surveys', label: 'Surveys', icon: '📊' },
    { page: 'calendar', label: 'Calendar', icon: '📅' },
    { page: 'activity', label: 'Recent Activity', icon: '⚡' },
    { page: 'storage', label: 'Storage', icon: '💾' }
  ],
  employee: [
    { page: 'dashboard', label: 'Dashboard', icon: '🏠' },
    { page: 'inbox', label: 'Work Inbox', icon: '📥', badgeId: 'my-task-count' },
    { page: 'surveys', label: 'Surveys', icon: '📊', badgeId: 'snb-badge-surveys-src' },
    { page: 'calendar', label: 'Calendar', icon: '📅' },
    { page: 'activity', label: 'Recent Activity', icon: '⚡' },
    { page: 'files', label: 'My Files', icon: '📄' },
    { page: 'tools', label: 'Tools', icon: '🛠️' }
  ]
};

const SAVED_PAGE_PREFIX = 'wm_last_page_';

function getSavedPageForUser(userId) {
  if (!userId) return null;
  try {
    return localStorage.getItem(SAVED_PAGE_PREFIX + userId) || null;
  } catch (e) {
    return null;
  }
}

function savePageForUser(userId, pageName) {
  if (!userId || !pageName) return;
  try {
    localStorage.setItem(SAVED_PAGE_PREFIX + userId, pageName);
  } catch (e) {}
}

function clearSavedPageForUser(userId) {
  if (!userId) return;
  try {
    localStorage.removeItem(SAVED_PAGE_PREFIX + userId);
  } catch (e) {}
}

function resolveValidPageForRole(pageName, role) {
  if (!pageName) return 'dashboard';
  if (pageName === 'settings') return 'settings';
  const items = SIDEBAR_NAV[role] || [];
  return items.some(item => item.page === pageName) ? pageName : 'dashboard';
}

function hasDeepLinkOrPendingNotif() {
  const h = window.location.hash || '';
  const isDeep = h.startsWith('#survey=') || h.startsWith('#task=') || h.startsWith('#notice=');
  return Boolean(isDeep || pendingNotificationSurveyId || pendingNotificationNoticeId || pendingNotificationTaskId);
}

let currentAppPage = 'dashboard';
let pageHistory = ['dashboard'];

function showPage(pageName, pushToHistory = true) {
  if (pushToHistory && pageName !== currentAppPage) {
    pageHistory.push(pageName);
  }
  currentAppPage = pageName;
  savePageForUser(currentUser?.id || currentProfile?.id, pageName);
  document.querySelectorAll('.app-page').forEach(el => {
    el.classList.toggle('active', el.dataset.pageGroup === pageName);
  });
  document.querySelectorAll('.sidebar-nav-btn[data-page]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.page === pageName);
  });
  document.querySelectorAll('.bnav-item[data-page]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.page === pageName);
  });

  const PAGE_TITLES = {
    dashboard: 'Dashboard',
    tasks: 'Tasks',
    inbox: 'Work Inbox',
    employees: 'Employees',
    surveys: 'Surveys',
    calendar: 'Calendar',
    activity: 'Recent Activity',
    storage: 'Storage',
    files: 'My Files',
    tools: 'Tools',
    settings: 'Settings'
  };
  const role = currentProfile?.role === 'boss' ? 'boss' : 'employee';
  const navItem = (SIDEBAR_NAV[role] || []).find(n => n.page === pageName);
  $('app-title').textContent = PAGE_TITLES[pageName] || (navItem ? navItem.label : 'Dashboard');

  if (pageName === 'calendar') {
    renderCalendarPage();
  } else if (pageName === 'activity') {
    renderActivityPage();
  } else if (pageName === 'settings') {
    renderSettingsPage();
  } else if (pageName === 'inbox') {
    renderWorkInbox();
  } else if (pageName === 'surveys' && typeof renderSurveysPage === 'function') {
    renderSurveysPage();
  }

  // Ensure top and bottom navigation bars are visible upon navigating
  showBars();

  // close the mobile sidebar and profile drawer after navigating
  closeEmployeeDrawer();
  $('notif-panel')?.classList.add('hidden');
  $('sidebar').classList.remove('open');
  $('sidebar-backdrop').classList.remove('open');
}

const BOTTOM_NAV = {
  employee: [
    { page: 'dashboard', label: 'Dashboard', icon: '🏠' },
    { page: 'inbox', label: 'Work Inbox', icon: '📥', badgeId: 'bnav-badge-inbox' },
    { page: 'surveys', label: 'Surveys', icon: '📊', badgeId: 'bnav-badge-surveys' },
    { page: 'files', label: 'My Files', icon: '📁' },
    { page: 'tools', label: 'Tools', icon: '🛠️' }
  ],
  boss: [
    { page: 'dashboard', label: 'Dashboard', icon: '🏠' },
    { page: 'tasks', label: 'Tasks', icon: '📋' },
    { page: 'employees', label: 'Employees', icon: '👥' },
    { page: 'settings', label: 'Settings', icon: '⚙️' }
  ]
};

function renderBottomNav() {
  const role = currentProfile?.role === 'boss' ? 'boss' : 'employee';
  const items = BOTTOM_NAV[role] || [];
  const bnav = $('bottom-nav');
  if (!bnav) return;

  bnav.innerHTML = items.map(item => `
    <button type="button" class="bnav-item ${item.page === currentAppPage ? 'active' : ''}" data-page="${item.page}">
      <span class="bnav-icon">${item.icon}</span>
      <span class="bnav-label">${item.label}</span>
      ${item.badgeId ? `<span class="bnav-badge" id="${item.badgeId}">0</span>` : ''}
    </button>
  `).join('');

  bnav.querySelectorAll('.bnav-item').forEach(btn => {
    btn.addEventListener('click', () => {
      showPage(btn.dataset.page);
    });
  });
}

function updateSidebarScrollFades() {
  const nav = $('sidebar-nav');
  const wrap = $('sidebar-nav-wrap');
  if (!nav || !wrap) return;
  const canUp = nav.scrollTop > 2;
  const canDown = nav.scrollTop + nav.clientHeight < nav.scrollHeight - 2;
  wrap.classList.toggle('can-scroll-up', canUp);
  wrap.classList.toggle('can-scroll-down', canDown);
}

function renderSidebarNav() {
  const role = currentProfile?.role === 'boss' ? 'boss' : 'employee';
  const items = SIDEBAR_NAV[role];
  const nav = $('sidebar-nav');

  const bossActionsHtml = role === 'boss' ? `
    <div class="sidebar-nav-divider" role="separator"></div>
    <button type="button" class="sidebar-nav-btn sidebar-nav-action" id="qc-new-task" title="New Task" aria-label="New Task">
      <span class="snb-icon">➕</span><span class="snb-label">New Task</span>
    </button>
    <button type="button" class="sidebar-nav-btn sidebar-nav-action" id="qc-new-announcement" title="New Announcement" aria-label="New Announcement">
      <span class="snb-icon">📢</span><span class="snb-label">New Announcement</span>
    </button>
  ` : '';

  nav.innerHTML = items.map(item => `
    <button type="button" class="sidebar-nav-btn" data-page="${item.page}" title="${item.label}" aria-label="${item.label}">
      <span class="snb-icon">${item.icon}</span><span class="snb-label">${item.label}</span>
      ${item.badgeId ? `<span class="snb-badge" id="snb-badge-${item.page}">0</span>` : ''}
    </button>
  `).join('') + `
    <button type="button" class="sidebar-nav-btn" data-page="settings" id="sidebar-settings-btn" title="Settings" aria-label="Settings">
      <span class="snb-icon">⚙️</span><span class="snb-label">Settings</span>
    </button>
  ` + bossActionsHtml;

  nav.querySelectorAll('.sidebar-nav-btn[data-page]').forEach(btn => {
    btn.addEventListener('click', () => showPage(btn.dataset.page));
  });

  $('qc-new-task')?.addEventListener('click', () => {
    closeMobileDrawer();
    showPage('dashboard');
    setTimeout(() => {
      $('assign-title')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('assign-title')?.focus();
    }, 100);
  });

  $('qc-new-announcement')?.addEventListener('click', () => {
    closeMobileDrawer();
    showPage('dashboard');
    if (typeof toggleNoticeForm === 'function') toggleNoticeForm(true);
    setTimeout(() => {
      $('notice-title')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('notice-title')?.focus();
    }, 100);
  });

  const uid = currentUser?.id || currentProfile?.id;
  const restored = hasDeepLinkOrPendingNotif()
    ? 'dashboard'
    : resolveValidPageForRole(getSavedPageForUser(uid), role);
  if (pageHistory.length <= 1) {
    pageHistory = [restored];
  }
  renderBottomNav();
  showPage(restored, false);
  requestAnimationFrame(updateSidebarScrollFades);
}

// keep the Work Inbox sidebar badge synced to the real task count
function updateSidebarInboxBadge() {
  const count = $('my-task-count');
  if (!count) return;
  const val = count.textContent;
  const badge = $('snb-badge-inbox');
  if (badge) badge.textContent = val;
  const bnavBadge = $('bnav-badge-inbox');
  if (bnavBadge) bnavBadge.textContent = val;
}

function closeMobileDrawer() {
  $('sidebar')?.classList.remove('open');
  $('sidebar-backdrop')?.classList.remove('open');
}

// ---- mobile sidebar toggle & backdrop tap ----
$('sidebar-toggle-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  const isOpen = $('sidebar').classList.toggle('open');
  $('sidebar-backdrop').classList.toggle('open', isOpen);
});

$('sidebar-backdrop').addEventListener('click', (e) => {
  e.preventDefault();
  closeMobileDrawer();
});

// Auto-close drawer when clicking on any action button inside it
$('sidebar').addEventListener('click', (e) => {
  if (e.target.closest('.sidebar-nav-btn')) {
    closeMobileDrawer();
  }
});

// Swipe-left gesture on drawer to close it smoothly
let drawerTouchStartX = 0;
let drawerTouchStartY = 0;

$('sidebar').addEventListener('touchstart', (e) => {
  if (e.touches && e.touches.length > 0) {
    drawerTouchStartX = e.touches[0].clientX;
    drawerTouchStartY = e.touches[0].clientY;
  }
}, { passive: true });

$('sidebar').addEventListener('touchend', (e) => {
  if (e.changedTouches && e.changedTouches.length > 0) {
    const diffX = drawerTouchStartX - e.changedTouches[0].clientX;
    const diffY = Math.abs(drawerTouchStartY - e.changedTouches[0].clientY);
    // If swiped left by more than 40px and horizontal movement exceeds vertical
    if (diffX > 40 && diffX > diffY) {
      closeMobileDrawer();
    }
  }
}, { passive: true });

// ---- desktop sidebar collapse (260px <-> 80px) ----
$('sidebar-collapse-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  const collapsed = $('sidebar').classList.toggle('collapsed');
  localStorage.setItem('eoffice-sidebar-collapsed', collapsed ? '1' : '0');
  requestAnimationFrame(updateSidebarScrollFades);
});
if (localStorage.getItem('eoffice-sidebar-collapsed') === '1') {
  $('sidebar').classList.add('collapsed');
}
$('sidebar-nav')?.addEventListener('scroll', updateSidebarScrollFades, { passive: true });
window.addEventListener('resize', updateSidebarScrollFades, { passive: true });

// ---- shared auto-hide top and bottom bars controller on scroll (mobile) ----
let lastScrollY = 0;
let lastScrollTarget = null;
let scrollTicking = false;
let barsAreHidden = false;
let currentScrollTarget = null;
let currentScrollSelector = 'window';

function getScrollInfo(e) {
  const rawTarget = e ? e.target : null;
  const isDoc = !rawTarget || rawTarget === document || rawTarget === window || rawTarget === document.documentElement || rawTarget === document.body;
  const target = isDoc ? (document.scrollingElement || document.documentElement || document.body) : rawTarget;
  const scrollY = isDoc
    ? (window.pageYOffset || window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0)
    : (target.scrollTop || 0);

  let selector = 'window';
  if (!isDoc && target) {
    if (target.id) {
      selector = '#' + target.id;
    } else if (target.className && typeof target.className === 'string') {
      selector = target.tagName.toLowerCase() + '.' + target.className.trim().split(/\s+/).slice(0, 2).join('.');
    } else if (target.tagName) {
      selector = target.tagName.toLowerCase();
    }
  }
  return { isDoc, target, scrollY, selector };
}

function shouldPreventBarsHide(target, isDoc = true) {
  // Desktop does not hide bars
  if (window.innerWidth > 900) return true;

  // Active input / textarea / select / contenteditable (keyboard open)
  const active = document.activeElement;
  if (active && (['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) || active.isContentEditable)) {
    return true;
  }

  // Notification center panel open
  const notifPanel = $('notif-panel');
  if (notifPanel && !notifPanel.classList.contains('hidden')) {
    return true;
  }

  // Mobile sidebar drawer open
  const sidebar = $('sidebar');
  if (sidebar && sidebar.classList.contains('open')) {
    return true;
  }

  // Employee details drawer / sheet open
  const empDrawer = $('employee-drawer');
  if (empDrawer && (empDrawer.classList.contains('open') || !empDrawer.classList.contains('hidden'))) {
    return true;
  }

  // Any modal open (only check modal-backdrop without .hidden)
  const openModal = document.querySelector('.modal-backdrop:not(.hidden)');
  if (openModal) {
    return true;
  }

  // Full-screen task detail view (keep its own header)
  const fsDetail = document.querySelector('.task-detail-fullscreen, .inbox-split-detail.task-detail-fullscreen');
  if (fsDetail && !fsDetail.classList.contains('hidden') && fsDetail.offsetParent !== null) {
    return true;
  }

  // Page / container shorter than the viewport (no room to scroll)
  if (isDoc) {
    const scrollHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight || 0);
    if (scrollHeight <= window.innerHeight + 30) {
      return true;
    }
  } else if (target && target.scrollHeight && target.clientHeight) {
    if (target.scrollHeight <= target.clientHeight + 20) {
      return true;
    }
  }

  return false;
}

function setBarsHidden(hide, info = null) {
  const isDoc = info ? info.isDoc : (!currentScrollTarget || currentScrollTarget === document || currentScrollTarget === document.documentElement || currentScrollTarget === document.body);
  const target = info ? info.target : currentScrollTarget;

  if (hide && shouldPreventBarsHide(target, isDoc)) {
    hide = false;
  }

  barsAreHidden = hide;

  const bnav = $('bottom-nav');
  const topbar = $('app-topbar') || document.querySelector('.topbar');

  if (hide) {
    document.body.classList.add('bars-hidden');
    bnav?.classList.add('nav-hidden');
    topbar?.classList.add('topbar-hidden');
  } else {
    document.body.classList.remove('bars-hidden');
    bnav?.classList.remove('nav-hidden');
    topbar?.classList.remove('topbar-hidden');
  }
}

function showBars() {
  lastScrollY = 0;
  lastScrollTarget = null;
  setBarsHidden(false);
}

document.addEventListener('scroll', (e) => {
  const info = getScrollInfo(e);
  currentScrollTarget = info.target;
  currentScrollSelector = info.selector;

  if (!scrollTicking) {
    window.requestAnimationFrame(() => {
      const currentScrollY = info.scrollY;

      // Reset baseline when scrolling target changes
      if (lastScrollTarget !== info.target) {
        lastScrollTarget = info.target;
        lastScrollY = currentScrollY;
      }

      const delta = currentScrollY - lastScrollY;

      if (window.innerWidth <= 900) {
        if (currentScrollY <= 20) {
          // Always visible at the very top of the page / container
          setBarsHidden(false, info);
        } else if (delta > 8 && currentScrollY > 60) {
          // Scroll down past 8px threshold hides both
          setBarsHidden(true, info);
        } else if (delta < -8) {
          // Small scroll up (8px threshold) shows both
          setBarsHidden(false, info);
        }
      } else {
        setBarsHidden(false, info);
      }

      lastScrollY = Math.max(0, currentScrollY);
      scrollTicking = false;
    });
    scrollTicking = true;
  }
}, { capture: true, passive: true });

// =========================================================
// GLOBAL SEARCH (topbar)
// =========================================================
const searchInput = $('global-search');
const searchResultsEl = $('search-results');

searchInput.addEventListener('input', () => {
  const q = searchInput.value.trim().toLowerCase();
  if (!q) { searchResultsEl.classList.add('hidden'); return; }

  const results = [];

  allTasksCache.forEach(t => {
    if (t.title.toLowerCase().includes(q)) {
      results.push({ type: 'Task', label: t.title, action: () => {
        searchResultsEl.classList.add('hidden');
        searchInput.value = '';
        openTaskDetail(t.id, { source: 'search' });
      }});
    }
  });

  const empList = currentProfile?.role === 'boss' ? employeesCache : employeeDirectoryCache;
  (empList || []).forEach(e => {
    if (e.full_name.toLowerCase().includes(q)) {
      results.push({ type: 'Employee', label: e.full_name, action: () => {
        if (currentProfile.role === 'boss') {
          showPage('employees');
        } else {
          showPage('dashboard');
        }
      }});
    }
  });

  searchResultsEl.classList.remove('hidden');
  if (results.length === 0) {
    searchResultsEl.innerHTML = '<div class="search-empty">No matches found.</div>';
    return;
  }

  searchResultsEl.innerHTML = results.slice(0, 8).map((r, i) => `
    <div class="search-result-row" data-idx="${i}">
      <span class="search-result-type">${r.type}</span>
      <span class="search-result-label">${escapeHtml(r.label)}</span>
    </div>
  `).join('');

  searchResultsEl.querySelectorAll('.search-result-row').forEach((row, i) => {
    row.addEventListener('click', () => {
      results[i].action();
      searchResultsEl.classList.add('hidden');
      searchInput.value = '';
    });
  });
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.topbar-search')) searchResultsEl.classList.add('hidden');
});

// ---- Tools & Utilities footer (dashboard) ----
document.querySelectorAll('.tu-btn[data-tu-page]').forEach(btn => {
  btn.addEventListener('click', () => showPage(btn.dataset.tuPage));
});
const tuSettingsBtn = $('tu-settings-btn');
if (tuSettingsBtn) tuSettingsBtn.addEventListener('click', () => showPage('settings'));
const tuSettingsBtnBoss = $('tu-settings-btn-boss');
if (tuSettingsBtnBoss) tuSettingsBtnBoss.addEventListener('click', () => showPage('settings'));
document.querySelectorAll('.tu-btn-soon').forEach(btn => {
  btn.addEventListener('click', () => alert('Coming soon!'));
});

// =========================================================
// CALENDAR PAGE (Shared for Boss and Employee)
// =========================================================
let calCurrentYear = new Date().getFullYear();
let calCurrentMonth = new Date().getMonth(); // 0-11
let calSelectedDate = toDateStr(new Date());
let calFilter = 'all'; // 'all' | 'holidays' | 'tasks'
let calScope = 'mine'; // 'mine' | 'everyone' (for employee)
let calShowAnnouncements = false;

function syncCalendarSelects() {
  const mSel = $('cal-month-select');
  const ySel = $('cal-year-select');

  if (ySel && ySel.children.length === 0) {
    let yHtml = '';
    for (let y = 2024; y <= 2035; y++) {
      yHtml += `<option value="${y}">${y}</option>`;
    }
    ySel.innerHTML = yHtml;
  }

  if (mSel) mSel.value = String(calCurrentMonth);
  if (ySel) ySel.value = String(calCurrentYear);
}

function initCalendar() {
  syncCalendarSelects();

  $('cal-month-select')?.addEventListener('change', async (e) => {
    calCurrentMonth = Number(e.target.value);
    await renderCalendarPage();
  });

  $('cal-year-select')?.addEventListener('change', async (e) => {
    calCurrentYear = Number(e.target.value);
    await renderCalendarPage();
  });

  $('cal-prev-btn')?.addEventListener('click', async () => {
    calCurrentMonth--;
    if (calCurrentMonth < 0) {
      calCurrentMonth = 11;
      calCurrentYear--;
    }
    await renderCalendarPage();
  });

  $('cal-next-btn')?.addEventListener('click', async () => {
    calCurrentMonth++;
    if (calCurrentMonth > 11) {
      calCurrentMonth = 0;
      calCurrentYear++;
    }
    await renderCalendarPage();
  });

  $('cal-today-btn')?.addEventListener('click', async () => {
    const today = new Date();
    calCurrentYear = today.getFullYear();
    calCurrentMonth = today.getMonth();
    calSelectedDate = toDateStr(today);
    await renderCalendarPage();
  });

  $('cal-manage-holidays-btn')?.addEventListener('click', () => {
    openManageHolidaysModal(calCurrentYear);
  });

  document.querySelectorAll('.cal-chip[data-cal-filter]').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.cal-chip[data-cal-filter]').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      calFilter = chip.dataset.calFilter;
      renderCalendarGrid();
      renderCalendarMonthHolidays();
      renderCalendarSelectedDay();
    });
  });

  // Employee scope toggle (Mine vs Everyone's)
  document.querySelectorAll('.inbox-scope-btn[data-cal-scope]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.inbox-scope-btn[data-cal-scope]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      calScope = btn.dataset.calScope;
      renderCalendarGrid();
      renderCalendarSelectedDay();
    });
  });

  // Boss employee filter dropdown
  $('cal-filter-employee')?.addEventListener('change', () => {
    renderCalendarGrid();
    renderCalendarSelectedDay();
  });

  // Announcements toggle
  $('cal-toggle-announcements')?.addEventListener('change', (e) => {
    calShowAnnouncements = e.target.checked;
    const legendNotice = $('cal-legend-notice-item');
    if (legendNotice) legendNotice.classList.toggle('hidden', !calShowAnnouncements);
    renderCalendarGrid();
    renderCalendarSelectedDay();
  });
}

function updateCalendarControlsVisibility() {
  const isBoss = currentProfile?.role === 'boss';
  const bossFilterWrap = $('cal-boss-filter-wrap');
  const empScopeToggle = $('cal-scope-toggle');
  const manageHolidaysBtn = $('cal-manage-holidays-btn');

  if (bossFilterWrap) bossFilterWrap.classList.toggle('hidden', !isBoss);
  if (empScopeToggle) empScopeToggle.classList.toggle('hidden', isBoss);
  if (manageHolidaysBtn) manageHolidaysBtn.classList.toggle('hidden', !isBoss);

  if (isBoss && $('cal-filter-employee')) {
    const sel = $('cal-filter-employee');
    const currentVal = sel.value;
    const empList = employeesCache.length > 0 ? employeesCache : (employeeDirectoryCache || []);
    sel.innerHTML = '<option value="all">All employees</option>' +
      empList.map(e => `<option value="${e.id}">${escapeHtml(e.full_name)}</option>`).join('');
    if (currentVal && sel.querySelector(`option[value="${currentVal}"]`)) {
      sel.value = currentVal;
    }
  }
}

function getCalendarFilteredTasks() {
  const isBoss = currentProfile?.role === 'boss';
  let tasks = allTasksCache || [];
  if (isBoss) {
    const empVal = $('cal-filter-employee')?.value || 'all';
    if (empVal !== 'all') {
      tasks = tasks.filter(t => t.assigned_to === empVal);
    }
  } else {
    if (calScope === 'mine') {
      tasks = tasks.filter(t => t.assigned_to === currentUser?.id);
    }
  }
  return tasks;
}

async function renderCalendarPage() {
  updateCalendarControlsVisibility();
  syncCalendarSelects();
  await loadHolidaysForYear(calCurrentYear);
  renderCalendarGrid();
  renderCalendarMonthHolidays();
  renderCalendarSelectedDay();
}

function renderCalendarGrid() {
  const gridEl = $('calendar-grid');
  const titleEl = $('calendar-month-year');
  if (!gridEl) return;

  const monthDate = new Date(calCurrentYear, calCurrentMonth, 1);
  if (titleEl) {
    titleEl.textContent = monthDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  // Get holidays for this year (+ previous and next year for month padding)
  const holidays = [
    ...getAllHolidays(calCurrentYear - 1),
    ...getAllHolidays(calCurrentYear),
    ...getAllHolidays(calCurrentYear + 1)
  ];
  const holidayMap = new Map();
  holidays.forEach(h => {
    if (!holidayMap.has(h.date)) holidayMap.set(h.date, []);
    holidayMap.get(h.date).push(h);
  });

  // Get tasks map by deadline
  const tasks = getCalendarFilteredTasks();
  const tasksMap = new Map();
  tasks.forEach(t => {
    if (t.deadline) {
      if (!tasksMap.has(t.deadline)) tasksMap.set(t.deadline, []);
      tasksMap.get(t.deadline).push(t);
    }
  });

  // Get notices map by event date OR posted date
  const noticesMap = new Map();
  if (noticesCache) {
    noticesCache.forEach(n => {
      const isRepeating = Boolean(n.repeat_type && n.repeat_type !== 'none');
      const eventDStr = n.event_at ? toDateStr(new Date(n.event_at)) : null;
      const postedDStr = n.created_at ? n.created_at.slice(0, 10) : null;
      if (eventDStr) {
        if (!noticesMap.has(eventDStr)) noticesMap.set(eventDStr, []);
        if (!noticesMap.get(eventDStr).some(x => x.id === n.id)) {
          noticesMap.get(eventDStr).push(n);
        }
      }
      // For repeating announcements, show ONLY the next occurrence (never on posted date)
      if (!isRepeating && calShowAnnouncements && postedDStr) {
        if (!noticesMap.has(postedDStr)) noticesMap.set(postedDStr, []);
        if (!noticesMap.get(postedDStr).some(x => x.id === n.id)) {
          noticesMap.get(postedDStr).push(n);
        }
      }
    });
  }

  const todayStr = toDateStr(new Date());
  const firstDay = new Date(calCurrentYear, calCurrentMonth, 1);
  const startDow = firstDay.getDay(); // 0 = Sunday
  const daysInMonth = new Date(calCurrentYear, calCurrentMonth + 1, 0).getDate();
  const daysInPrevMonth = new Date(calCurrentYear, calCurrentMonth, 0).getDate();

  const totalCells = Math.ceil((startDow + daysInMonth) / 7) * 7;
  let html = '';

  for (let i = 0; i < totalCells; i++) {
    let dayNum;
    let isOtherMonth = false;
    let cellDate;

    if (i < startDow) {
      // Previous month
      dayNum = daysInPrevMonth - startDow + 1 + i;
      isOtherMonth = true;
      const prevM = calCurrentMonth === 0 ? 11 : calCurrentMonth - 1;
      const prevY = calCurrentMonth === 0 ? calCurrentYear - 1 : calCurrentYear;
      cellDate = toDateStr(new Date(prevY, prevM, dayNum));
    } else if (i < startDow + daysInMonth) {
      // Current month
      dayNum = i - startDow + 1;
      cellDate = toDateStr(new Date(calCurrentYear, calCurrentMonth, dayNum));
    } else {
      // Next month
      dayNum = i - (startDow + daysInMonth) + 1;
      isOtherMonth = true;
      const nextM = calCurrentMonth === 11 ? 0 : calCurrentMonth + 1;
      const nextY = calCurrentMonth === 11 ? calCurrentYear + 1 : calCurrentYear;
      cellDate = toDateStr(new Date(nextY, nextM, dayNum));
    }

    const isToday = cellDate === todayStr;
    const isSelected = cellDate === calSelectedDate;

    const dayHolidays = holidayMap.get(cellDate) || [];
    const dayTasks = tasksMap.get(cellDate) || [];
    const dayNotices = noticesMap.get(cellDate) || [];

    // Strongest holiday priority: gazetted > company > restricted > weekly
    const holidayRank = { gazetted: 4, company: 3, restricted: 2, weekly: 1 };
    let strongestHoliday = null;
    let maxRank = 0;
    dayHolidays.forEach(h => {
      const r = holidayRank[h.type] || 0;
      if (r > maxRank) {
        maxRank = r;
        strongestHoliday = h;
      }
    });

    // Cell tint class & tiny letter badge (G / R / C)
    // Tint uses the strongest type. Weekly offs get neutral gray cell tint only.
    const showHolidayCell = (calFilter === 'all' || calFilter === 'holidays') && !!strongestHoliday;
    let cellHolidayClass = '';
    let cellBadgeHtml = '';

    if (showHolidayCell) {
      if (strongestHoliday.type === 'gazetted') {
        cellHolidayClass = 'cal-day-holiday-gazetted';
        cellBadgeHtml = '<span class="cal-cell-badge cal-cell-badge-gazetted" title="Gazetted Holiday">G</span>';
      } else if (strongestHoliday.type === 'company') {
        cellHolidayClass = 'cal-day-holiday-company';
        cellBadgeHtml = '<span class="cal-cell-badge cal-cell-badge-company" title="Company Holiday">C</span>';
      } else if (strongestHoliday.type === 'restricted') {
        cellHolidayClass = 'cal-day-holiday-restricted';
        cellBadgeHtml = '<span class="cal-cell-badge cal-cell-badge-restricted" title="Restricted Holiday (Optional)">R</span>';
      } else if (strongestHoliday.type === 'weekly') {
        cellHolidayClass = 'cal-day-holiday-weekly';
      }
    }

    // Indicator dots: Tasks and Notices ONLY. Holidays are NEVER shown as dots.
    const dots = [];
    if (calFilter === 'all' || calFilter === 'tasks') {
      dayTasks.forEach(t => {
        let type = 'pending';
        if (isOverdue(t)) type = 'overdue';
        else if (t.status === 'complete') type = 'complete';
        else if (t.status === 'in_progress') type = 'progress';
        dots.push({ type, title: t.title });
      });
    }
    if (calShowAnnouncements && (calFilter === 'all') && dayNotices.length > 0) {
      dayNotices.forEach(n => {
        dots.push({ type: 'notice', title: n.title });
      });
    }

    const maxVisibleDots = 3;
    const visibleDots = dots.slice(0, maxVisibleDots);
    const overflowDots = dots.length - maxVisibleDots;

    const dotsHtml = visibleDots.map(d => {
      if (d.type === 'overdue') {
        return '<span class="cal-dot cal-dot-task-overdue" title="Overdue task">!</span>';
      }
      return `<span class="cal-dot ${d.type === 'notice' ? 'cal-dot-notice' : 'cal-dot-task-' + d.type}" title="${escapeHtml(d.title || '')}"></span>`;
    }).join('') + (overflowDots > 0 ? `<span class="cal-dot-more">+${overflowDots}</span>` : '');

    // Holiday name inside cell: only on desktop (>900px, hidden on mobile via CSS),
    // and NEVER for weekly offs. If multiple holidays on date, join their names.
    const nonWeeklyHolidays = dayHolidays.filter(h => h.type !== 'weekly');
    const holidayTitleHtml = (showHolidayCell && nonWeeklyHolidays.length > 0)
      ? `<div class="cal-day-holiday-title ${strongestHoliday.type || 'gazetted'}" title="${escapeHtml(nonWeeklyHolidays.map(h => h.name).join(' / '))}">${escapeHtml(nonWeeklyHolidays.map(h => h.name).join(' / '))}</div>`
      : '';

    html += `
      <div class="cal-day ${cellHolidayClass} ${isOtherMonth ? 'cal-day-other-month' : ''} ${isToday ? 'cal-day-today' : ''} ${isSelected ? 'cal-day-selected' : ''}" data-date="${cellDate}">
        <div class="cal-day-number">
          <span class="cal-day-number-text">${dayNum}</span>
          ${cellBadgeHtml}
        </div>
        ${holidayTitleHtml}
        <div class="cal-day-dots">${dotsHtml}</div>
      </div>
    `;
  }

  gridEl.innerHTML = html;

  // Day cell click events
  gridEl.querySelectorAll('.cal-day').forEach(cell => {
    cell.addEventListener('click', () => {
      const dStr = cell.dataset.date;
      selectCalendarDay(dStr);
    });
  });
}

function renderCalendarMonthHolidays() {
  const listEl = $('cal-month-holidays-list');
  const countEl = $('cal-month-holidays-count');
  if (!listEl) return;

  const targetMonthStr = `${calCurrentYear}-${String(calCurrentMonth + 1).padStart(2, '0')}`;
  const allForYear = getAllHolidays(calCurrentYear);
  const monthHolidays = allForYear.filter(h => h.date.startsWith(targetMonthStr));

  if (countEl) {
    countEl.textContent = `${monthHolidays.length} holiday${monthHolidays.length === 1 ? '' : 's'}`;
  }

  if (monthHolidays.length === 0) {
    listEl.innerHTML = '<div class="cal-empty-msg" style="grid-column:1/-1;">No holidays in this month.</div>';
    return;
  }

  const dows = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const badgeLabels = { gazetted: 'Gazetted', restricted: 'Optional', company: 'Company', weekly: 'Weekly Off' };

  listEl.innerHTML = monthHolidays.map(h => {
    const d = parseDateStr(h.date);
    const dayNum = d.getDate();
    const dow = dows[d.getDay()];
    const type = h.type || 'gazetted';
    const bText = type === 'restricted' ? 'Optional' : (badgeLabels[type] || type);

    return `
      <div class="cal-hmonth-item" data-date="${h.date}" title="Click to view events for ${formatDate(h.date)}">
        <div class="cal-hmonth-date-sq ${type}">
          <span class="day-num">${dayNum}</span>
          <span class="day-dow">${dow}</span>
        </div>
        <div class="cal-hmonth-info">
          <div class="cal-hmonth-name">${escapeHtml(h.name)}</div>
          <div><span class="hbadge hbadge-${type}">${escapeHtml(bText)}</span></div>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.cal-hmonth-item').forEach(item => {
    item.addEventListener('click', () => {
      const dStr = item.dataset.date;
      selectCalendarDay(dStr);
    });
  });
}

function selectCalendarDay(dateStr) {
  calSelectedDate = dateStr;
  document.querySelectorAll('.cal-day').forEach(cell => {
    cell.classList.toggle('cal-day-selected', cell.dataset.date === dateStr);
  });
  renderCalendarSelectedDay();
}

function renderCalendarSelectedDay() {
  const contentEl = $('cal-selected-day-content');
  const titleEl = $('cal-selected-day-title');
  const subEl = $('cal-selected-day-sub');
  if (!contentEl) return;

  if (!calSelectedDate) {
    if (titleEl) titleEl.textContent = 'Events';
    if (subEl) subEl.textContent = 'Select a date';
    contentEl.innerHTML = '<div class="cal-empty-msg">No date selected.</div>';
    return;
  }

  const d = parseDateStr(calSelectedDate);
  const formattedDate = d.toLocaleDateString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });

  if (titleEl) titleEl.textContent = formattedDate;

  const holidays = [
    ...getAllHolidays(d.getFullYear() - 1),
    ...getAllHolidays(d.getFullYear()),
    ...getAllHolidays(d.getFullYear() + 1)
  ];
  const dayHolidays = holidays.filter(h => h.date === calSelectedDate);
  const tasks = getCalendarFilteredTasks().filter(t => t.deadline === calSelectedDate);
  const notices = (noticesCache || []).filter(n => {
    const isRepeating = Boolean(n.repeat_type && n.repeat_type !== 'none');
    const eventDStr = n.event_at ? toDateStr(new Date(n.event_at)) : null;
    const postedDStr = n.created_at ? n.created_at.slice(0, 10) : null;
    if (eventDStr === calSelectedDate) return true;
    if (!isRepeating && calShowAnnouncements && postedDStr === calSelectedDate) return true;
    return false;
  });

  const showHolidays = (calFilter === 'all' || calFilter === 'holidays') && dayHolidays.length > 0;
  const showTasks = (calFilter === 'all' || calFilter === 'tasks') && tasks.length > 0;
  const showNotices = (calFilter === 'all') && notices.length > 0;

  const totalItems = (showHolidays ? dayHolidays.length : 0) + (showTasks ? tasks.length : 0) + (showNotices ? notices.length : 0);
  if (subEl) {
    subEl.textContent = totalItems === 0
      ? 'No events scheduled'
      : `${totalItems} event${totalItems === 1 ? '' : 's'}`;
  }

  if (totalItems === 0) {
    contentEl.innerHTML = '<div class="cal-empty-msg">No holidays or deadlines on this date.</div>';
    return;
  }

  let html = '';

  // 1. Holiday cards (renders EVERY holiday on this date)
  if (showHolidays) {
    const typeLabel = { gazetted: 'Gazetted Holiday', restricted: 'Restricted Holiday (Optional)', company: 'Company Holiday', weekly: 'Weekly Off' };
    dayHolidays.forEach(h => {
      html += `
        <div class="cal-card cal-holiday-card ${h.type || 'gazetted'}">
          <div class="cal-card-title">${escapeHtml(h.name)}</div>
          <div class="cal-card-meta">
            <span class="hbadge hbadge-${h.type || 'gazetted'}">
              ${typeLabel[h.type] || h.type}
            </span>
            <span>${formatDate(h.date)}</span>
          </div>
        </div>
      `;
    });
  }

  // 2. Task cards
  if (showTasks) {
    tasks.forEach(t => {
      const overdue = isOverdue(t);
      const isComplete = t.status === 'complete';
      let statusTagHtml = '';
      if (overdue) {
        statusTagHtml = '<span class="tag cal-task-tag-overdue" style="background:#FEE2E2;color:#B91C1C;font-weight:700;padding:2px 8px;border-radius:4px;font-size:11px;">⚠️ Overdue</span>';
      } else if (isComplete) {
        statusTagHtml = '<span class="tag" style="background:#D1FAE5;color:#065F46;font-weight:600;padding:2px 8px;border-radius:4px;font-size:11px;">Complete</span>';
      } else if (t.status === 'in_progress') {
        statusTagHtml = '<span class="tag" style="background:#DBEAFE;color:#1E40AF;font-weight:600;padding:2px 8px;border-radius:4px;font-size:11px;">In Progress</span>';
      } else if (t.status === 'accepted') {
        statusTagHtml = '<span class="tag" style="background:#FEF3C7;color:#92400E;font-weight:600;padding:2px 8px;border-radius:4px;font-size:11px;">Accepted</span>';
      } else {
        statusTagHtml = '<span class="tag" style="background:#FEF3C7;color:#92400E;font-weight:600;padding:2px 8px;border-radius:4px;font-size:11px;">New</span>';
      }

      const empName = t.employee?.full_name || 'Unassigned';
      html += `
        <div class="cal-card cal-task-card cal-card-clickable ${overdue ? 'is-overdue' : ''} ${isComplete ? 'is-complete' : ''}" data-task-id="${t.id}" data-task-title="${escapeHtml(t.title)}" title="Click to view task details and comments">
          <div class="cal-card-title">${escapeHtml(t.title)}</div>
          <div class="cal-card-meta">
            <span class="cal-card-author">👤 ${escapeHtml(empName)}</span>
            ${statusTagHtml}
          </div>
        </div>
      `;
    });
  }

  // 3. Announcements & Scheduled Meetings
  if (showNotices) {
    notices.forEach(n => {
      const authorName = n.author?.full_name || 'Admin';
      const eventBadgeInfo = n.event_at ? formatNoticeEventTime(n.event_at) : null;
      const eventBadgeHtml = eventBadgeInfo
        ? `<span class="notice-event-badge ${eventBadgeInfo.isUnderOneHour ? 'is-imminent' : (eventBadgeInfo.isPassed ? 'is-passed' : 'is-upcoming')}" style="margin-left:6px;font-size:11px;">📅 ${escapeHtml(eventBadgeInfo.badgeText)}</span>`
        : '';
      html += `
        <div class="cal-card cal-notice-card cal-card-clickable" data-notice-id="${n.id}" title="Click to view on Announcement Board">
          <div class="cal-card-title">📢 ${escapeHtml(n.title)} ${eventBadgeHtml}</div>
          <div class="cal-card-meta">
            <span class="cal-card-author">By ${escapeHtml(authorName)}</span>
            <span class="tag" style="background:#EDE9FE;color:#5B21B6;font-weight:600;padding:2px 8px;border-radius:4px;font-size:11px;">${escapeHtml(n.category || 'Notice')}</span>
          </div>
        </div>
      `;
    });
  }

  contentEl.innerHTML = html;

  // Add click handlers on task cards to open task detail view
  contentEl.querySelectorAll('.cal-task-card.cal-card-clickable').forEach(card => {
    card.addEventListener('click', () => {
      const taskId = card.dataset.taskId;
      openTaskDetail(taskId, { source: 'calendar' });
    });
  });

  // Add click handlers on announcement cards to navigate to Announcement Board
  contentEl.querySelectorAll('.cal-notice-card.cal-card-clickable').forEach(card => {
    card.addEventListener('click', () => {
      const noticeId = card.dataset.noticeId;
      highlightAnnouncement(noticeId);
    });
  });
}

initCalendar();
initManageHolidays();

// =========================================================
// RECENT ACTIVITY FEED (Shared for Boss and Employee)
// =========================================================
let activityFeedCache = [];
let activityFilter = 'all'; // 'all' | 'tasks' | 'comments' | 'announcements'
let activityDisplayLimit = 20;

function formatRelativeTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  const diffMs = Date.now() - d.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins === 1) return '1 min ago';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours === 1) return '1 hour ago';
  if (hours < 24) return `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return '1 day ago';
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function getActivityDayGroupLabel(dateStr) {
  if (!dateStr) return 'Earlier';
  const d = new Date(dateStr);
  const itemDateStr = toDateStr(d);
  const todayStr = toDateStr(new Date());
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = toDateStr(yesterday);

  if (itemDateStr === todayStr) return 'Today';
  if (itemDateStr === yesterdayStr) return 'Yesterday';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

async function loadRecentActivityFeed() {
  if (!currentUser) return;
  const isBoss = currentProfile?.role === 'boss';

  try {
    // 1. Fetch task_events (assigned, reassigned, accepted, started, completed)
    const eventsPromise = sb
      .from('task_events')
      .select(`
        *,
        from_profile:profiles!task_events_from_employee_fkey(full_name),
        to_profile:profiles!task_events_to_employee_fkey(full_name),
        actor_profile:profiles!task_events_actor_fkey(full_name)
      `)
      .order('created_at', { ascending: false })
      .limit(30)
      .then(res => res.data || [])
      .catch(() => []);

    // 2. Fetch task_comments (comments + attachments)
    const commentsPromise = sb
      .from('task_comments')
      .select(`
        *,
        author_profile:profiles!task_comments_author_fkey(full_name)
      `)
      .order('created_at', { ascending: false })
      .limit(30)
      .then(res => res.data || [])
      .catch(() => []);

    // 3. Fetch notices (announcements)
    const noticesPromise = sb
      .from('notices')
      .select(`
        *,
        author:profiles!notices_created_by_fkey(full_name)
      `)
      .order('created_at', { ascending: false })
      .limit(30)
      .then(res => res.data || (noticesCache || []))
      .catch(() => noticesCache || []);

    const [events, comments, notices] = await Promise.all([
      eventsPromise,
      commentsPromise,
      noticesPromise
    ]);

    const feedItems = [];

    // Map task events
    events.forEach(ev => {
      const task = allTasksCache.find(t => t.id === ev.task_id);
      // For employee, if task is not in their visible tasks cache, omit
      if (!isBoss && !task) return;

      const taskTitle = task ? task.title : 'Task';
      const actorName = ev.actor_profile?.full_name || 'Someone';
      const toName = ev.to_profile?.full_name || 'an employee';
      const fromName = ev.from_profile?.full_name || 'an employee';

      let icon = '📋';
      let sentence = '';

      if (ev.event_type === 'assigned') {
        icon = '📋';
        sentence = `<strong>${escapeHtml(actorName)}</strong> assigned '<strong>${escapeHtml(taskTitle)}</strong>' to <strong>${escapeHtml(toName)}</strong>`;
      } else if (ev.event_type === 'reassigned') {
        icon = '🔄';
        sentence = `<strong>${escapeHtml(actorName)}</strong> reassigned '<strong>${escapeHtml(taskTitle)}</strong>' from <strong>${escapeHtml(fromName)}</strong> to <strong>${escapeHtml(toName)}</strong>`;
      } else if (ev.event_type === 'accepted') {
        icon = '👍';
        sentence = `<strong>${escapeHtml(actorName)}</strong> accepted '<strong>${escapeHtml(taskTitle)}</strong>'`;
      } else if (ev.event_type === 'started') {
        icon = '▶️';
        sentence = `<strong>${escapeHtml(actorName)}</strong> started work on '<strong>${escapeHtml(taskTitle)}</strong>'`;
      } else if (ev.event_type === 'completed') {
        icon = '✅';
        sentence = `<strong>${escapeHtml(actorName)}</strong> completed '<strong>${escapeHtml(taskTitle)}</strong>'`;
      } else {
        sentence = `<strong>${escapeHtml(actorName)}</strong> updated '<strong>${escapeHtml(taskTitle)}</strong>'`;
      }

      feedItems.push({
        id: `ev-${ev.id}`,
        type: 'tasks',
        icon,
        sentence,
        created_at: ev.created_at,
        taskId: ev.task_id,
        taskTitle
      });
    });

    // Map task comments
    comments.forEach(c => {
      const task = allTasksCache.find(t => t.id === c.task_id);
      if (!isBoss && !task) return;

      const taskTitle = task ? task.title : 'Task';
      const authorName = c.author_profile?.full_name || 'Someone';
      let icon = '💬';
      let sentence = '';

      if (c.attachment_url) {
        icon = '📎';
        sentence = `<strong>${escapeHtml(authorName)}</strong> added an attachment to '<strong>${escapeHtml(taskTitle)}</strong>'`;
      } else {
        icon = '💬';
        sentence = `<strong>${escapeHtml(authorName)}</strong> commented on '<strong>${escapeHtml(taskTitle)}</strong>'`;
      }

      feedItems.push({
        id: `com-${c.id}`,
        type: 'comments',
        icon,
        sentence,
        created_at: c.created_at,
        taskId: c.task_id,
        taskTitle
      });
    });

    // Map notices
    notices.forEach(n => {
      const authorName = n.author?.full_name || 'Admin';
      feedItems.push({
        id: `not-${n.id}`,
        type: 'announcements',
        icon: '📢',
        sentence: `<strong>${escapeHtml(authorName)}</strong> posted an announcement: '<strong>${escapeHtml(n.title)}</strong>'`,
        created_at: n.created_at,
        taskId: null,
        taskTitle: null
      });
    });

    // Sort newest first
    feedItems.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    activityFeedCache = feedItems;

    // Render displays
    renderRecentActivityDashboard();
    if (currentAppPage === 'activity') {
      renderActivityPage();
    }
  } catch (err) {
    console.error('loadRecentActivityFeed error:', err);
  }
}

function groupActivityItemsByDay(items) {
  const groups = [];
  const map = new Map();

  items.forEach(item => {
    const label = getActivityDayGroupLabel(item.created_at);
    if (!map.has(label)) {
      const group = { label, items: [] };
      map.set(label, group);
      groups.push(group);
    }
    map.get(label).items.push(item);
  });

  return groups;
}

function renderActivityItemsHtml(items) {
  if (!items || items.length === 0) {
    return '<div class="activity-empty-msg">No activity recorded yet.</div>';
  }

  const groups = groupActivityItemsByDay(items);
  return groups.map(g => `
    <div class="activity-day-group">
      <div class="activity-day-header">${escapeHtml(g.label)}</div>
      <div class="activity-day-items">
        ${g.items.map(item => `
          <div class="activity-item ${item.taskId ? 'activity-item-clickable' : ''}" ${item.taskId ? `data-task-id="${item.taskId}" data-task-title="${escapeHtml(item.taskTitle)}"` : ''} title="${item.taskId ? 'Click to view task details and comments' : ''}">
            <span class="activity-icon">${item.icon}</span>
            <div class="activity-body">
              <div class="activity-text">${item.sentence}</div>
              <div class="activity-meta">${formatRelativeTime(item.created_at)}</div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `).join('');
}

function attachActivityClickListeners(container) {
  if (!container) return;
  container.querySelectorAll('.activity-item-clickable[data-task-id]').forEach(el => {
    el.addEventListener('click', () => {
      const taskId = el.dataset.taskId;
      openTaskDetail(taskId, { source: 'activity' });
    });
  });
}

function renderRecentActivityDashboard() {
  const isBoss = currentProfile?.role === 'boss';
  const targetId = isBoss ? 'recent-activity-dashboard-boss' : 'recent-activity-dashboard-emp';
  const container = $(targetId);
  if (!container) return;

  const top10 = activityFeedCache.slice(0, 10);
  container.innerHTML = renderActivityItemsHtml(top10);
  attachActivityClickListeners(container);
}

function renderActivityPage() {
  const listEl = $('activity-full-list');
  const paginationRow = $('activity-pagination-row');
  if (!listEl) return;

  let filtered = activityFeedCache;
  if (activityFilter !== 'all') {
    filtered = filtered.filter(item => item.type === activityFilter);
  }

  const visibleItems = filtered.slice(0, activityDisplayLimit);
  listEl.innerHTML = renderActivityItemsHtml(visibleItems);
  attachActivityClickListeners(listEl);

  if (paginationRow) {
    if (visibleItems.length < filtered.length) {
      paginationRow.classList.remove('hidden');
    } else {
      paginationRow.classList.add('hidden');
    }
  }
}

function initActivityFeed() {
  // Wire "View all" dashboard buttons
  ['activity-view-all-btn-boss', 'activity-view-all-btn-emp'].forEach(id => {
    $(id)?.addEventListener('click', () => showPage('activity'));
  });

  // Wire full activity filter chips
  document.querySelectorAll('.act-chip[data-act-filter]').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.act-chip[data-act-filter]').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      activityFilter = chip.dataset.actFilter;
      activityDisplayLimit = 20;
      renderActivityPage();
    });
  });

  // Wire "Load more" button
  $('activity-load-more-btn')?.addEventListener('click', () => {
    activityDisplayLimit += 20;
    renderActivityPage();
  });

  // Refresh on app returning to foreground
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && currentUser) {
      loadRecentActivityFeed();
    }
  });

  const AppPlugin = isNativeApp() ? getCapacitorPlugin('App') : null;
  if (AppPlugin && typeof AppPlugin.addListener === 'function') {
    try {
      AppPlugin.addListener('appStateChange', (state) => {
        if (state.isActive) {
          updateNativeSafeAreaInsets();
          if (currentUser) {
            loadRecentActivityFeed();
          }
        }
      });
    } catch (e) {
      console.warn('appStateChange listener error:', e);
    }
  }
}

initActivityFeed();

// =========================================================
// SETTINGS PAGE (Shared for Boss and Employee)
// =========================================================
function renderSettingsPage() {
  if (!currentUser) return;

  // Account card
  const nameEl = $('set-acc-name');
  if (nameEl) nameEl.textContent = currentProfile?.full_name || '—';
  const emailEl = $('set-acc-email');
  if (emailEl) emailEl.textContent = currentUser?.email || currentProfile?.email || '—';
  const roleEl = $('set-acc-role');
  if (roleEl) roleEl.textContent = currentProfile?.role === 'boss' ? 'Boss (Administrator)' : 'Employee';
  const desigEl = $('set-acc-designation');
  if (desigEl) desigEl.textContent = currentProfile?.designation || '—';
  const deptEl = $('set-acc-department');
  if (deptEl) deptEl.textContent = currentProfile?.department || '—';

  // Appearance card
  const theme = getThemePref();
  const descEl = $('set-theme-desc');
  if (descEl) descEl.textContent = theme === 'dark' ? 'Current: Dark mode' : 'Current: Light mode';
  const themeBtn = $('settings-theme-toggle-btn');
  if (themeBtn) themeBtn.textContent = theme === 'dark' ? '☀️ Switch to Light Mode' : '🌙 Switch to Dark Mode';

  // Notifications card
  updatePushButtonState();

  // About card
  const aboutApp = $('set-about-app');
  if (aboutApp) aboutApp.textContent = BRAND?.APP_NAME || 'Work Management';
  const aboutDept = $('set-about-dept');
  if (aboutDept) aboutDept.textContent = BRAND?.DEPARTMENT_NAME || 'Work Management';
  const aboutVer = $('set-about-version');
  if (aboutVer) aboutVer.textContent = '1.0.0';

  // Holidays management card (Boss only)
  const isBoss = currentProfile?.role === 'boss';
  $('settings-holidays-card')?.classList.toggle('hidden', !isBoss);

  // Session card
  const logoutUserEl = $('set-logout-user-email');
  if (logoutUserEl) logoutUserEl.textContent = currentUser?.email || 'user';
}

function initSettingsPage() {
  $('settings-open-pw-btn')?.addEventListener('click', openChangePasswordModal);
  $('settings-theme-toggle-btn')?.addEventListener('click', toggleTheme);
  $('settings-test-notif-btn')?.addEventListener('click', sendTestPushNotification);
  $('settings-open-holidays-btn')?.addEventListener('click', () => {
    openManageHolidaysModal(new Date().getFullYear());
  });
}

initSettingsPage();

// ---- Android Back button handler ----
let lastBackPressTime = 0;

function handleAppBackButton() {
  // 0a. Close landing mobile menu if open
  const lpNav = $('lp-nav-links');
  if (lpNav && lpNav.classList.contains('is-open') && typeof window.closeLandingMenu === 'function') {
    window.closeLandingMenu();
    return true;
  }

  // Reappear both bars when navigating back
  showBars();

  // 0. Close / cancel announcement edit form first if active or expanded
  if (editingNoticeId !== null) {
    cancelNoticeEdit();
    return true;
  }
  const noticeWrap = $('notice-form-wrap');
  if (noticeWrap && !noticeWrap.classList.contains('hidden') && isNoticeFormExpanded) {
    toggleNoticeForm(false);
    return true;
  }

  // 1. Close any open modals
  const openModals = [
    'survey-photo-modal',
    'survey-fill-modal',
    'survey-builder-modal',
    'csv-import-modal',
    'manage-holidays-modal',
    'add-employee-modal',
    'history-modal',
    'comments-modal',
    'full-tasks-modal',
    'reassign-modal',
    'change-pw-modal',
    'file-picker-modal'
  ];
  for (const modalId of openModals) {
    const el = $(modalId);
    if (el && !el.classList.contains('hidden')) {
      el.classList.add('hidden');
      return true;
    }
  }

  // 2. Close profile drawer
  const profileDrawer = $('profile-drawer-backdrop');
  if (profileDrawer && !profileDrawer.classList.contains('hidden')) {
    profileDrawer.classList.add('hidden');
    $('profile-drawer')?.classList.remove('open');
    return true;
  }

  // 3. Close notification panel
  const notifPanel = $('notif-panel');
  if (notifPanel && !notifPanel.classList.contains('hidden')) {
    notifPanel.classList.add('hidden');
    return true;
  }

  // 4. Close mobile sidebar drawer
  const sidebar = $('sidebar');
  if (sidebar && sidebar.classList.contains('open')) {
    sidebar.classList.remove('open');
    $('sidebar-backdrop')?.classList.remove('open');
    return true;
  }

  // 5. If fullscreen task detail is active, close it and return to the previous view
  const panel = $('inbox-detail-panel');
  if (panel && panel.classList.contains('task-detail-fullscreen')) {
    closeTaskDetailFullscreen();
    return true;
  }

  // 6. If Work Inbox split detail view is active on mobile, return to ticket list
  const splitEl = document.querySelector('.inbox-split.detail-active');
  if (splitEl) {
    splitEl.classList.remove('detail-active');
    return true;
  }

  // 7. Navigate to previous page in app history
  if (pageHistory.length > 1) {
    pageHistory.pop(); // remove current page
    const prevPage = pageHistory[pageHistory.length - 1];
    showPage(prevPage, false);
    return true;
  }

  // 6. Double-tap to exit when already on dashboard
  const now = Date.now();
  if (now - lastBackPressTime < 2000) {
    const AppPlugin = isNativeApp() ? getCapacitorPlugin('App') : null;
    if (AppPlugin && typeof AppPlugin.exitApp === 'function') {
      try {
        AppPlugin.exitApp();
      } catch (err) {
        console.warn('exitApp error:', err);
      }
    }
    return false;
  } else {
    lastBackPressTime = now;
    // Show brief toast/hint
    const toast = document.createElement('div');
    toast.textContent = 'Press back again to exit';
    toast.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.85);color:#fff;padding:8px 16px;border-radius:20px;font-size:13px;z-index:9999;box-shadow:0 4px 12px rgba(0,0,0,0.4);pointer-events:none;';
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 1800);
    return true;
  }
}

// Attach listener to Capacitor App plugin if available, or fallback to browser popstate
const AppPlugin = isNativeApp() ? getCapacitorPlugin('App') : null;
if (AppPlugin && typeof AppPlugin.addListener === 'function') {
  try {
    AppPlugin.addListener('backButton', () => {
      handleAppBackButton();
    });
  } catch (err) {
    console.warn('App backButton listener registration error:', err);
  }
}

window.addEventListener('popstate', () => {
  handleAppBackButton();
});

boot();
