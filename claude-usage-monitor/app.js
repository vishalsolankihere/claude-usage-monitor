(() => {
  const $ = (id) => document.getElementById(id);
  const KEY_NAME = 'claudeMonitorPairingKey';
  let keyVisible = false;
  let toastTimer;
  let lastSnapshotSignature = '';
  const events = [];

  function toast(message) {
    const el = $('toast'); el.textContent = message; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }
  function loadKey() {
    const key = localStorage.getItem(KEY_NAME) || '';
    $('pairingKey').value = key;
    $('keyState').textContent = key ? 'Ready to pair' : 'Not generated';
    $('copyKey').disabled = !key;
  }
  function createKey() {
    const bytes = new Uint8Array(32); crypto.getRandomValues(bytes);
    const key = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(KEY_NAME, key); loadKey(); keyVisible = true; updateKeyVisibility();
    toast('Private pairing key created. Copy it into the extension settings.');
  }
  function updateKeyVisibility() { $('pairingKey').type = keyVisible ? 'text' : 'password'; }
  async function copyKey() {
    const key = localStorage.getItem(KEY_NAME);
    if (!key) return;
    try { await navigator.clipboard.writeText(key); toast('Pairing key copied.'); }
    catch { $('pairingKey').select(); toast('Select and copy your pairing key.'); }
  }
  function fmtDate(value) {
    if (!value) return 'Not detected';
    const d = new Date(value); if (Number.isNaN(d.getTime())) return 'Not detected';
    return d.toLocaleString([], { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' });
  }
  function relative(value) {
    if (!value) return '—';
    const ms = new Date(value).getTime() - Date.now();
    if (Number.isNaN(ms)) return '—';
    if (ms <= 0) return 'Reset time passed';
    const total = Math.floor(ms / 60000), d = Math.floor(total / 1440), h = Math.floor((total % 1440) / 60), m = total % 60;
    if (d) return `${d}d ${h}h`;
    if (h) return `${h}h ${m}m`;
    return `${m}m`;
  }
  function addEvent(title, detail, kind='info', time=new Date().toISOString()) {
    const signature = `${title}|${detail}|${time.slice(0, 15)}`;
    if (events.some(e => e.signature === signature)) return;
    events.unshift({title, detail, kind, time, signature});
    events.splice(8);
    renderEvents();
  }
  function renderEvents() {
    $('activityCount').textContent = String(events.length);
    const host = $('activityList');
    if (!events.length) {
      host.innerHTML = '<div class="empty-activity"><span class="empty-icon">⌁</span><strong>Nothing to report yet</strong><p>Usage checks and reset events will appear here once your browser is connected.</p></div>';
      return;
    }
    host.innerHTML = events.map(e => `<div class="activity-item"><span class="activity-symbol">${e.kind === 'alert' ? '!' : e.kind === 'success' ? '✓' : '·'}</span><div><strong>${escapeHtml(e.title)}</strong><p>${escapeHtml(e.detail)}</p></div><time>${new Date(e.time).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</time></div>`).join('');
  }
  function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function setConnection(mode, text) {
    const pill = $('connectionPill'); pill.className = `status-chip ${mode}`; $('connectionText').textContent = text;
  }
  function renderStatus(status, updatedAt) {
    const connected = Boolean(status && status.observedAt);
    if (!connected) return;
    const limited = status.isLimitReached === true;
    const resetElapsed = status.resetWindowElapsed === true;
    const near = status.nearLimit === true;
    const page = status.pageDetected === true;
    const stale = Date.now() - new Date(updatedAt || status.observedAt).getTime() > 3 * 60 * 1000;
    if (resetElapsed) setConnection('status-warn', 'Reset window passed');
    else if (stale) setConnection('status-idle', 'Waiting for refresh');
    else if (limited) setConnection('status-bad', 'Limit detected');
    else if (near) setConnection('status-warn', 'Near limit');
    else setConnection('status-online', 'Browser connected');

    $('availabilityIcon').innerHTML = resetElapsed ? '<span>◷</span>' : (limited ? '<span>!</span>' : (near ? '<span>◒</span>' : '<span>◎</span>'));
    $('availabilityTitle').textContent = resetElapsed ? 'Reset window reached — verify' : (limited ? 'Claude limit detected' : (near ? 'Approaching your usage limit' : (page ? 'No limit block detected' : 'Waiting for Claude Usage page')));
    $('availabilityDetail').textContent = resetElapsed ? 'The countdown passed. Claude may still be limited by another window; open Claude and verify before resuming.' : (limited ? 'Claude appears to have blocked usage. We are watching the reset window.' : (near ? `The page exposed a usage value near your configured alert threshold.` : (page ? 'Your visible Usage page is being monitored. This is not a guarantee of remaining capacity.' : 'Open Claude Settings → Usage to provide the latest session and weekly reset details.')));
    $('activityBar').style.width = `${limited ? 100 : (typeof status.percentUsed === 'number' ? status.percentUsed : 10)}%`;
    $('lastSeen').textContent = `Last checked ${fmtDate(updatedAt || status.observedAt)}`;
    $('sourceLabel').textContent = status.browser ? `Source: Claude.ai · ${status.browser}` : 'Source: Claude.ai';

    const session = status.currentSession || {};
    const weekly = status.weekly || {};
    $('sessionReset').textContent = session.resetAt ? relative(session.resetAt) : (session.resetText || '—');
    $('sessionCaption').textContent = session.resetAt ? 'Estimated time until session reset' : (session.resetText ? 'Reset information detected' : 'No countdown detected on page');
    $('sessionAt').textContent = fmtDate(session.resetAt);
    $('weeklyReset').textContent = weekly.resetAt ? relative(weekly.resetAt) : (weekly.resetText || '—');
    $('weeklyCaption').textContent = weekly.resetAt ? 'Estimated time until weekly reset' : (weekly.resetText ? 'Reset information detected' : 'No countdown detected on page');
    $('weeklyAt').textContent = fmtDate(weekly.resetAt);

    const signature = JSON.stringify({limited,resetElapsed,near,session:session.resetAt,weekly:weekly.resetAt,obs:status.observedAt?.slice(0,16)});
    if (signature !== lastSnapshotSignature) {
      lastSnapshotSignature = signature;
      if (resetElapsed) addEvent('Reset window passed', 'Claude may be available again, but another limit can still apply. Verify in Claude.', 'success', status.observedAt);
      else if (limited) addEvent('Usage limit detected', 'The Claude page displayed a usage-limit message.', 'alert', status.observedAt);
      else if (near) addEvent('Usage threshold reached', 'The visible usage indicator crossed your alert threshold.', 'alert', status.observedAt);
      else if (page) addEvent('Usage page checked', 'The extension read the visible session and weekly summary.', 'info', status.observedAt);
    }
    if (stale) setConnection('status-idle', 'Waiting for refresh');
  }
  async function poll() {
    const key = localStorage.getItem(KEY_NAME);
    if (!key) { setConnection('status-idle','Not connected'); return; }
    try {
      const res = await fetch('/api/snapshot', {cache:'no-store', headers:{'Authorization':`Bearer ${key}`}});
      if (res.status === 404) { setConnection('status-idle','Waiting for extension'); return; }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to read usage status');
      renderStatus(data.status, data.updatedAt);
    } catch (err) {
      setConnection('status-warn','Storage not ready');
      $('availabilityTitle').textContent = 'Dashboard storage unavailable';
      $('availabilityDetail').textContent = err.message;
    }
  }
  $('generateKey').addEventListener('click', createKey);
  $('copyKey').addEventListener('click', copyKey);
  $('toggleKey').addEventListener('click', () => { keyVisible = !keyVisible; updateKeyVisibility(); });
  loadKey();
  fetch('/api/health', {cache:'no-store'}).then(r=>r.json()).then(data=>{
    if (!data.storageConfigured) { setConnection('status-warn','Setup required'); $('availabilityTitle').textContent='Connect dashboard storage'; $('availabilityDetail').textContent='Add your Supabase environment variables in Vercel and redeploy.'; }
  }).catch(()=>{});
  poll(); setInterval(poll, 15000);
})();
