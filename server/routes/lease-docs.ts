// server/routes/lease-docs.ts
// Stores the signed lease agreement files (tenant-signed / landlord-signed / final agreement) on the server
// and returns a URL that is saved on the lease row (leases.tenant_signed_doc_url / landlord_signed_doc_url).
import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { isTenant } from '../lib/tenant-policy';

const router = Router();
const DIR = process.env.LEASE_DOCS_DIR || path.resolve(process.cwd(), 'uploads', 'lease-docs');
const ALLOWED = new Set(['pdf', 'png', 'jpg', 'jpeg', 'doc', 'docx']);
const MIME: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

// POST /api/lease-docs  { fileName, dataUrl }  ->  { url, fileName }
router.post('/api/lease-docs', async (req: Request, res: Response) => {
  if (isTenant(req)) return res.status(403).json({ error: 'Not permitted' });
  const { fileName, dataUrl } = req.body || {};
  const m = /^data:[^;,]*;base64,(.+)$/s.exec(String(dataUrl || ''));
  if (!m) return res.status(400).json({ error: 'A file is required' });
  const ext = String(fileName || '').split('.').pop()?.toLowerCase() || '';
  if (!ALLOWED.has(ext)) return res.status(400).json({ error: 'Unsupported file type. Use PDF, image or Word.' });
  try {
    await fs.promises.mkdir(DIR, { recursive: true });
    const stored = `${crypto.randomUUID()}.${ext}`;
    await fs.promises.writeFile(path.join(DIR, stored), Buffer.from(m[1], 'base64'));
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0];
    res.status(201).json({ url: `${proto}://${req.get('host')}/api/lease-docs/${stored}`, fileName: String(fileName) });
  } catch (e: any) {
    console.error('[lease-docs.upload]', e?.message);
    res.status(500).json({ error: 'Could not store the document' });
  }
});

// GET /api/lease-docs/:file  (staff, signed-in session)
router.get('/api/lease-docs/:file', (req: Request, res: Response) => {
  if (isTenant(req)) return res.status(403).json({ error: 'Not permitted' });
  const file = String(req.params.file || '');
  if (!/^[0-9a-f-]{36}\.[a-z0-9]{2,5}$/.test(file)) return res.status(404).json({ error: 'Not found' });
  const full = path.join(DIR, file);
  if (!fs.existsSync(full)) return res.status(404).json({ error: 'Not found' });
  res.setHeader('Content-Type', MIME[file.split('.').pop()!] || 'application/octet-stream');
  res.sendFile(full);
});

export default router;
