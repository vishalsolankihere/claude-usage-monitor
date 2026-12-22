const api = globalThis.browser || globalThis.chrome;
const DEFAULTS = { dashboardUrl: '', pairingKey: '', threshold: 85, notifications: true };

function storageGet(keys) {
  if (globalThis.browser) return browser.storage.local.get(keys);
  return new Promise(resolve => chrome.storage.local.get(keys, resolve));
}
function storageSet(values) {
  if (globalThis.browser) return browser.storage.local.set(values);
  return new Promise(resolve => chrome.storage.local.set(values, resolve));
}
function notify(id, title, message) {
  return new Promise(resolve => {
    try {
      const result = api.notifications.create(id, { type:'basic', iconUrl:'icon-128.png', title, message, priority:2 });
      if (result && typeof result.then === 'function') result.then(resolve).catch(()=>resolve()); else resolve();
    } catch { resolve(); }
  });
}
function validDashboard(url) { try { const u=new URL(url); return u.protocol==='https:' || u.hostname==='localhost'; } catch { return false; } }
async function postSnapshot(settings, state) {
  if (!settings.pairingKey || !validDashboard(settings.dashboardUrl)) return;
  try {
    const response = await fetch(`${settings.dashboardUrl.replace(/\/$/,'')}/api/snapshot`, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ key:settings.pairingKey, status:state })
    });
    if (!response.ok) throw new Error(`Dashboard returned ${response.status}`);
    await storageSet({ lastSyncAt:new Date().toISOString(), lastSyncError:'' });
  } catch (error) { await storageSet({ lastSyncError:String(error.message || error).slice(0,180) }); }
}
async function scheduleResetAlarm(state) {
  const candidates = [state.currentSession?.resetAt, state.weekly?.resetAt].filter(Boolean).map(v => new Date(v).getTime()).filter(v => Number.isFinite(v) && v > Date.now());
  if (!candidates.length) return;
  const when = Math.min(...candidates);
  try { await api.alarms.create('claude-reset-window', { when }); } catch {}
}

async function handleSnapshot(snapshot) {
  const stored = await storageGet(['settings','lastSnapshot','manualLimitUntil','lastNearNoticeAt','resetNoticeKey']);
  const settings = { ...DEFAULTS, ...(stored.settings || {}) };
  const previous = stored.lastSnapshot || {};
  const threshold = Math.max(50, Math.min(99, Number(settings.threshold) || 85));
  const pct = typeof snapshot.percentUsed === 'number' ? snapshot.percentUsed : null;
  const nearLimit = pct !== null && pct >= threshold;
  const state = { ...snapshot, nearLimit, percentUsed:pct };
  const previousLimited = previous.isLimitReached === true;
  const currentLimited = state.isLimitReached === true;

  if (settings.notifications && currentLimited && !previousLimited) {
    await notify('claude-limit-reached','Claude usage limit detected','Claude appears to have reached a usage limit. We will watch the reset window.');
  }
  if (currentLimited) await scheduleResetAlarm(state);
  if (settings.notifications && nearLimit && !previous.nearLimit) {
    await notify('claude-near-limit','Claude usage is running low',`The visible usage indicator is at ${pct}%.`);
  }
  if (!nearLimit && stored.lastNearNoticeAt) await storageSet({lastNearNoticeAt:''});

  const previousReset = previous.currentSession?.resetAt || previous.weekly?.resetAt || stored.manualLimitUntil || '';
  const resetKey = previousReset ? `reset:${previousReset}` : '';
  const resetPassed = previousLimited && previousReset && Date.now() >= new Date(previousReset).getTime();
  if (settings.notifications && resetPassed && !currentLimited && stored.resetNoticeKey !== resetKey) {
    await notify('claude-reset-window','Claude reset window reached','The reset time has passed and no limit block is visible on the current page. Open Claude and verify before resuming.');
    await storageSet({ resetNoticeKey:resetKey, manualLimitUntil:'' });
  }
  if (state.resetWindowElapsed && currentLimited) state.resetWindowElapsed = true;
  await storageSet({ lastSnapshot:state, lastSeenAt:state.observedAt });
  await postSnapshot(settings, state);
}

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'CLAUDE_USAGE_SNAPSHOT') {
    handleSnapshot(message.snapshot).then(()=>sendResponse?.({ok:true})).catch(()=>sendResponse?.({ok:false}));
    return true;
  }
  if (message?.type === 'GET_MONITOR_STATE') {
    storageGet(['settings','lastSnapshot','lastSyncAt','lastSyncError','manualLimitUntil']).then(sendResponse);
    return true;
  }
  if (message?.type === 'MARK_LIMIT_REACHED') {
    storageGet(['lastSnapshot','settings']).then(async data => {
      const until = data.lastSnapshot?.currentSession?.resetAt || data.lastSnapshot?.weekly?.resetAt || '';
      const manual = { ...(data.lastSnapshot || {}), isLimitReached:true, availability:'limit_reached', observedAt:new Date().toISOString(), manualLimitUntil:until || null };
      await storageSet({lastSnapshot:manual, manualLimitUntil:until});
      await scheduleResetAlarm(manual);
      const settings = { ...DEFAULTS, ...(data.settings || {}) };
      if (settings.notifications) await notify('claude-manual-limit','Claude limit marked manually','We will notify you when the detected reset time passes.');
      await postSnapshot(settings, manual); sendResponse({ok:true});
    });
    return true;
  }
  if (message?.type === 'OPEN_USAGE') {
    api.tabs.create({ url:'https://claude.ai/settings/usage' });
    sendResponse?.({ok:true});
  }
  return false;
});


if (api.alarms?.onAlarm?.addListener) api.alarms.onAlarm.addListener(async alarm => {
  if (alarm?.name !== 'claude-reset-window') return;
  const data = await storageGet(['settings','lastSnapshot','resetNoticeKey']);
  const settings = { ...DEFAULTS, ...(data.settings || {}) };
  const previous = data.lastSnapshot || {};
  if (!previous.isLimitReached) return;
  const resetAt = previous.currentSession?.resetAt || previous.weekly?.resetAt || '';
  const key = resetAt ? `reset:${resetAt}` : `reset:${new Date(alarm.scheduledTime || Date.now()).toISOString()}`;
  if (settings.notifications && data.resetNoticeKey !== key) {
    await notify('claude-reset-window','Claude reset window reached','The reset countdown has passed. Claude may still be limited by another window. Open Claude and verify before resuming.');
  }
  const updated = { ...previous, resetWindowElapsed:true, availability:'reset_window_elapsed', observedAt:new Date().toISOString() };
  await storageSet({ lastSnapshot:updated, resetNoticeKey:key });
  await postSnapshot(settings, updated);
  await scheduleResetAlarm(updated);
});

api.runtime.onInstalled.addListener(async () => {
  const data = await storageGet(['settings']);
  if (!data.settings) await storageSet({settings:DEFAULTS});
});
