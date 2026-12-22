import { createHash } from 'node:crypto';

export function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store');
}

export function pairingHash(key) {
  return createHash('sha256').update(key, 'utf8').digest('hex');
}

export function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return { url, serviceKey };
}

export function validKey(key) {
  return typeof key === 'string' && key.length >= 32 && key.length <= 160 && /^[A-Za-z0-9_-]+$/.test(key);
}

export function sanitizeStatus(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const allowed = [
    'observedAt', 'pageDetected', 'availability', 'isLimitReached',
    'limitMessageDetected', 'currentSession', 'weekly', 'percentUsed', 'nearLimit',
    'monitoring', 'browser', 'lastError', 'notificationState', 'manualLimitUntil', 'resetWindowElapsed'
  ];
  const out = {};
  for (const k of allowed) {
    if (!(k in input)) continue;
    const value = input[k];
    if (typeof value === 'string') out[k] = value.slice(0, 240);
    else if (typeof value === 'number' && Number.isFinite(value)) out[k] = Math.max(0, Math.min(100, value));
    else if (typeof value === 'boolean' || value === null) out[k] = value;
    else if (typeof value === 'object' && value !== null && !Array.isArray(value) && ['currentSession', 'weekly'].includes(k)) {
      const nested = {};
      for (const nk of ['label', 'resetText', 'resetAt', 'percentUsed', 'remainingText']) {
        const nv = value[nk];
        if (typeof nv === 'string') nested[nk] = nv.slice(0, 240);
        else if (typeof nv === 'number' && Number.isFinite(nv)) nested[nk] = Math.max(0, Math.min(100, nv));
      }
      out[k] = nested;
    }
  }
  // Do not accept arbitrary page text, URL query strings, or chat content.
  if (out.observedAt && Number.isNaN(Date.parse(out.observedAt))) delete out.observedAt;
  return out;
}

export async function supabaseRequest(path, options = {}) {
  const cfg = getSupabaseConfig();
  if (!cfg) throw new Error('Supabase is not configured on this deployment.');
  const response = await fetch(`${cfg.url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      'Content-Type': 'application/json',
      ...options.headers
    }
  });
  const raw = await response.text();
  if (!response.ok) throw new Error(`Storage request failed (${response.status}).`);
  return raw ? JSON.parse(raw) : null;
}
