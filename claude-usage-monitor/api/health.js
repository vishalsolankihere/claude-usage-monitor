import { setCors, getSupabaseConfig } from './_shared.js';
export default function handler(req, res) {
  setCors(res);
  if (req.method !== 'GET') return res.status(405).json({ ok: false });
  return res.status(200).json({ ok: true, storageConfigured: Boolean(getSupabaseConfig()), now: new Date().toISOString() });
}
