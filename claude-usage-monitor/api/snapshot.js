import { setCors, pairingHash, validKey, sanitizeStatus, supabaseRequest, getSupabaseConfig } from '../lib/server.js';

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!getSupabaseConfig()) return res.status(503).json({ error: 'Storage is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel.' });

  if (req.method === 'POST') {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    if (!validKey(body.key)) return res.status(400).json({ error: 'A valid pairing key is required.' });
    const status = sanitizeStatus(body.status);
    if (!status) return res.status(400).json({ error: 'A usage status object is required.' });
    const hash = pairingHash(body.key);
    await supabaseRequest('usage_snapshots?on_conflict=pairing_hash', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ pairing_hash: hash, status, updated_at: new Date().toISOString() })
    });
    return res.status(200).json({ ok: true, updatedAt: new Date().toISOString() });
  }

  if (req.method === 'GET') {
    const auth = req.headers?.authorization || req.headers?.Authorization || '';
    const key = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!validKey(key)) return res.status(400).json({ error: 'A valid pairing key is required.' });
    const hash = pairingHash(key);
    const rows = await supabaseRequest(`usage_snapshots?pairing_hash=eq.${hash}&select=status,updated_at&limit=1`);
    if (!rows?.length) return res.status(404).json({ error: 'No browser snapshot yet.' });
    return res.status(200).json({ status: rows[0].status, updatedAt: rows[0].updated_at });
  }

  res.setHeader('Allow', 'GET, POST, OPTIONS');
  return res.status(405).json({ error: 'Method not allowed.' });
}
