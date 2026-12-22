(() => {
  if (window.__claudeUsageMonitorInstalled) return;
  window.__claudeUsageMonitorInstalled = true;
  const api = globalThis.browser || globalThis.chrome;
  const isUsagePage = () => /\/settings\/usage/.test(location.pathname);
  // On the Usage page we read that page's visible summary. Elsewhere we inspect
  // only alert/live-region elements so conversation text is never scanned.
  const textOf = () => {
    if (isUsagePage()) return (document.body?.innerText || '').slice(0, 30000);
    return [...document.querySelectorAll('[role="alert"], [aria-live="assertive"], [data-testid*="toast"]')]
      .map(node => (node.innerText || '').slice(0, 1000)).join(' ').slice(0, 5000);
  };

  function durationToMs(raw) {
    const s = raw.toLowerCase();
    const matches = [...s.matchAll(/(\d+)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m)/g)];
    if (!matches.length) return null;
    let total = 0;
    for (const m of matches) {
      const n = Number(m[1]); const u = m[2];
      total += n * (/^d|day/.test(u) ? 86400000 : (/^h|hour|hr/.test(u) ? 3600000 : 60000));
    }
    return total || null;
  }
  function findReset(section) {
    const patterns = [
      /resets?\s+(?:in|after)\s+((?:\d+\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m)\s*)+)/i,
      /(?:available|refresh(?:es)?|reset(?:s)?)\s+in\s+((?:\d+\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m)\s*)+)/i
    ];
    for (const rx of patterns) {
      const m = section.match(rx);
      if (m) { const ms = durationToMs(m[1]); if (ms) return { resetText: m[0], resetAt: new Date(Date.now() + ms).toISOString() }; }
    }
    const absolute = section.match(/(?:resets?|reset(?:s)?\s+at)\s*(?:on\s+)?((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)?\s*[A-Z][a-z]{2,8}\s+\d{1,2}(?:,?\s+\d{4})?(?:\s+(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm))?)/i);
    if (absolute) {
      const d = new Date(absolute[1]);
      if (!Number.isNaN(d.getTime())) return { resetText: absolute[0], resetAt: d.toISOString() };
    }
    const timeOnly = section.match(/resets?\s+(?:at\s+)?(\d{1,2}:\d{2}\s*(?:am|pm)?)/i);
    if (timeOnly) {
      const d = new Date(); const parsed = new Date(`${d.toDateString()} ${timeOnly[1]}`);
      if (!Number.isNaN(parsed.getTime())) { if (parsed < d) parsed.setDate(parsed.getDate()+1); return { resetText: timeOnly[0], resetAt: parsed.toISOString() }; }
    }
    return { resetText: '', resetAt: '' };
  }
  function sectionAround(lines, heading, fallbackCount=8) {
    const index = lines.findIndex(line => heading.test(line));
    if (index < 0) return '';
    let out = [];
    for (let i=index; i<Math.min(lines.length,index+fallbackCount); i++) {
      if (i>index && /^(current session|weekly limits?|weekly usage|fable weekly)/i.test(lines[i])) break;
      out.push(lines[i]);
    }
    return out.join(' ');
  }
  function percentInSection(section) {
    const pct = section.match(/(\d{1,3})\s*%\s*(?:used|of|consumed)?/i);
    if (pct) return Math.min(100, Number(pct[1]));
    const nodes = [...document.querySelectorAll('[role="progressbar"], progress')];
    for (const node of nodes) {
      let parent = node;
      for (let i=0;i<5 && parent;i++,parent=parent.parentElement) {
        const t = (parent.innerText || '').toLowerCase();
        if (t.includes('current session') || t.includes('weekly')) {
          const value = Number(node.getAttribute('aria-valuenow') ?? node.value);
          const max = Number(node.getAttribute('aria-valuemax') ?? node.max ?? 100);
          if (Number.isFinite(value) && max > 0) return Math.round(Math.min(100, value/max*100));
        }
      }
    }
    return null;
  }
  function parse() {
    const text = textOf();
    const lines = text.split(/\n+/).map(s=>s.trim()).filter(Boolean);
    const current = sectionAround(lines, /^current session$/i, 12);
    const weekly = sectionAround(lines, /^weekly limits?$/i, 12) || sectionAround(lines, /^weekly usage$/i, 12);
    const sessionReset = findReset(current);
    const weeklyReset = findReset(weekly);
    const limitRx = /(?:you(?:'|’)ve|you have) reached (?:your )?(?:claude )?(?:usage )?limit|usage limit (?:has been )?reached|limit reached|you(?:'|’)re out of (?:your )?(?:weekly )?usage|try again after (?:your )?(?:usage )?limit/i;
    const isLimitReached = limitRx.test(text);
    const sessionPct = percentInSection(current);
    const weeklyPct = percentInSection(weekly);
    const percentUsed = [sessionPct, weeklyPct].filter(v=>typeof v==='number').length ? Math.max(...[sessionPct,weeklyPct].filter(v=>typeof v==='number')) : null;
    return {
      observedAt: new Date().toISOString(), pageDetected: isUsagePage(),
      availability: isLimitReached ? 'limit_reached' : 'not_marked_limited', isLimitReached,
      limitMessageDetected: isLimitReached, currentSession: { label:'Current session', ...sessionReset, percentUsed: sessionPct },
      weekly: { label:'Weekly limit', ...weeklyReset, percentUsed: weeklyPct },
      percentUsed, nearLimit: typeof percentUsed === 'number' && percentUsed >= 85,
      monitoring: true, browser: /safari/i.test(navigator.userAgent) ? 'Safari' : (/edg\//i.test(navigator.userAgent) ? 'Edge' : (/chrome/i.test(navigator.userAgent) ? 'Chromium' : 'Browser'))
    };
  }
  let timer;
  function send() {
    if (!api?.runtime?.sendMessage) return;
    const snapshot = parse();
    try { api.runtime.sendMessage({ type:'CLAUDE_USAGE_SNAPSHOT', snapshot }); } catch {}
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(send, 500); }
  send();
  setInterval(send, 45000);
  const observer = new MutationObserver(schedule);
  if (document.body) observer.observe(document.body, {subtree:true, childList:true, characterData:true});
  window.addEventListener('focus', schedule);
})();
