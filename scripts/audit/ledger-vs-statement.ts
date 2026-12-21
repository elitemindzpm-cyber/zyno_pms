/**
 * Read-only audit: tenant receivable ledger (GL 12413xxx) against the invoice sub-ledger, plus data-integrity checks.
 * Writes nothing.   npx tsx scripts/audit/ledger-vs-statement.ts
 */
import prisma from '../../server/lib/prisma';
const q = (s: string) => prisma.$queryRawUnsafe(s) as Promise<any[]>;
const n = (x: any) => Number(x) || 0;
const r2 = (x: number) => Math.round(x * 100) / 100;
const day = (d: any) => (d ? new Date(d).toISOString().slice(0, 10) : '');

(async () => {
  const today = new Date().toISOString().slice(0, 10);
  const leases = await q(`select l.id, l.lease_number, l.lease_status, l.commencement_date, l.expiry_date, l.actual_vacate_date, l.customer_id, l.unit_id, u.unit_code, u.status unit_status from leases l left join units u on u.id=l.unit_id where l.deleted_at is null`);
  const leaseById = new Map(leases.map((l) => [String(l.id), l]));
  const custName = new Map((await q(`select id, full_name from customers`)).map((c) => [String(c.id), String(c.full_name)]));

  // 1. Ledger balance per customer. Lines without a customer are attributed through their lease or unit.
  const lines = await q(`select l.customer_id, l.lease_id, l.unit_id, l.debit_amount d, l.credit_amount c, v.voucher_number, v.status from fin_voucher_lines l join fin_vouchers v on v.id=l.voucher_id where l.account_code like '12413%'`);
  const leaseByUnit = new Map<string, any>();
  leases.filter((l) => !/cancel/i.test(l.lease_status)).forEach((l) => { const k = String(l.unit_id); const cur = leaseByUnit.get(k); if (!cur || day(l.commencement_date) > day(cur.commencement_date)) leaseByUnit.set(k, l); });
  const gl = new Map<string, number>(); let unattributed = 0, unattributedCount = 0;
  for (const ln of lines) {
    if (/void|cancel|draft/i.test(String(ln.status))) continue;
    let cid = ln.customer_id ? String(ln.customer_id) : '';
    if (!cid && ln.lease_id) cid = String(leaseById.get(String(ln.lease_id))?.customer_id || '');
    if (!cid && ln.unit_id) cid = String(leaseByUnit.get(String(ln.unit_id))?.customer_id || '');
    const amt = n(ln.d) - n(ln.c);
    if (!cid) { unattributed += amt; unattributedCount++; continue; }
    gl.set(cid, (gl.get(cid) || 0) + amt);
  }

  // 2. Invoice sub-ledger: invoices less what is paid, less posted credit notes, plus posted debit notes.
  const inv = await q(`select customer_id, lease_id, amount, paid_amount, status from fin_ar_invoices`);
  const notes = await q(`select party_id, note_type, amount, status from fin_credit_debit_notes where status='POSTED'`);
  const sub = new Map<string, number>();
  for (const i of inv) {
    let cid = i.customer_id ? String(i.customer_id) : String(leaseById.get(String(i.lease_id))?.customer_id || '');
    if (!cid) continue;
    sub.set(cid, (sub.get(cid) || 0) + n(i.amount) - n(i.paid_amount));
  }
  for (const nt of notes) { const cid = String(nt.party_id || ''); if (!cid) continue; sub.set(cid, (sub.get(cid) || 0) + (/credit/i.test(nt.note_type) ? -n(nt.amount) : n(nt.amount))); }

  const out: string[] = [];
  out.push('=== 1. Ledger (GL 12413) vs invoice sub-ledger, by tenant (difference > 0.50) ===');
  const ids = new Set([...gl.keys(), ...sub.keys()]);
  const diffs = [...ids].map((id) => ({ id, name: custName.get(id) || id, gl: r2(gl.get(id) || 0), sub: r2(sub.get(id) || 0) })).map((x) => ({ ...x, diff: r2(x.gl - x.sub) })).filter((x) => Math.abs(x.diff) > 0.5).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  diffs.slice(0, 40).forEach((x) => out.push(x.id.slice(0,8)+" "+`${x.name.padEnd(46)} ledger ${String(x.gl).padStart(12)}  invoices ${String(x.sub).padStart(12)}  diff ${String(x.diff).padStart(12)}`));
  out.push(`${diffs.length} tenants differ. Ledger lines that belong to no tenant: ${unattributedCount} lines, net ${r2(unattributed)}.`);

  // 3. Integrity
  const open = (l: any) => !/closed|checkout|checked_out|terminated|cancel|renewed|expired/i.test(String(l.lease_status));
  out.push('\n=== 2. Units with more than one open lease overlapping ===');
  const byUnit = new Map<string, any[]>(); leases.filter(open).forEach((l) => { const k = String(l.unit_code); (byUnit.get(k) || byUnit.set(k, []).get(k)!).push(l); });
  let c2 = 0; for (const [u, ls] of byUnit) { const s = ls.slice().sort((a, b) => day(a.commencement_date).localeCompare(day(b.commencement_date))); for (let i = 1; i < s.length; i++) if (day(s[i].commencement_date) <= day(s[i - 1].expiry_date)) { out.push(`${u}: ${s[i - 1].lease_number} (${day(s[i - 1].commencement_date)}..${day(s[i - 1].expiry_date)}) overlaps ${s[i].lease_number} (${day(s[i].commencement_date)}..${day(s[i].expiry_date)})`); c2++; } }
  if (!c2) out.push('none');
  out.push('\n=== 3. Active leases past their end date with no later lease on the unit ===');
  let c3 = 0; for (const l of leases.filter((x) => /^active$/i.test(x.lease_status) && day(x.expiry_date) && day(x.expiry_date) < today)) { const later = leases.some((o) => o.id !== l.id && o.unit_id === l.unit_id && !/cancel/i.test(o.lease_status) && day(o.commencement_date) > day(l.commencement_date)); if (!later) { out.push(`${l.unit_code} ${l.lease_number} ended ${day(l.expiry_date)} (no move-out recorded)`); c3++; } }
  if (!c3) out.push('none');
  out.push('\n=== 4. Closed leases with no move-out date ===');
  const c4 = leases.filter((l) => /closed|checkout|terminated/i.test(l.lease_status) && !l.actual_vacate_date); c4.forEach((l) => out.push(`${l.unit_code} ${l.lease_number} closed, end date ${day(l.expiry_date)}`)); if (!c4.length) out.push('none');
  out.push('\n=== 5. Units whose status disagrees with their leases ===');
  let c5 = 0; for (const [u, ls] of byUnit) { const live = ls.some((l) => day(l.commencement_date) <= today && (!day(l.expiry_date) || day(l.expiry_date) >= today)); const st = String(ls[0].unit_status || ''); if (live && /available|vacant/i.test(st)) { out.push(`${u}: has a live lease but is "${st}"`); c5++; } }
  const stale = await q(`select unit_code, status from units where status in ('Occupied','Leased') `); for (const u of stale) { const ls = byUnit.get(String(u.unit_code)) || []; const live = ls.some((l) => day(l.commencement_date) <= today && (!day(l.expiry_date) || day(l.expiry_date) >= today)); if (!live) { out.push(`${u.unit_code}: "${u.status}" but no live lease`); c5++; } }
  if (!c5) out.push('none');
  out.push('\n=== 6. Posted receipt / journal vouchers hitting tenant receivables with no customer, lease or unit ===');
  const c6 = await q(`select v.voucher_number, v.voucher_type, v.voucher_date from fin_voucher_lines l join fin_vouchers v on v.id=l.voucher_id where l.account_code like '12413%' and l.customer_id is null and l.lease_id is null and l.unit_id is null and v.status='Posted' and v.voucher_type in ('Receipt','Journal') group by v.voucher_number, v.voucher_type, v.voucher_date order by v.voucher_date`);
  c6.slice(0, 40).forEach((v) => out.push(`${v.voucher_number} ${v.voucher_type} ${day(v.voucher_date)}`)); out.push(`${c6.length} vouchers`);
  out.push('\n=== 7. Supplier ledgers: same name on more than one active account ===');
  const dup = await q(`select account_name, group_concat(account_code) codes, count(*) n from fin_coa_accounts where account_code like '21000%' and account_code<>'21000' and is_active=1 group by account_name having n>1`); dup.forEach((d) => out.push(`${d.account_name}: ${d.codes}`)); if (!dup.length) out.push('none');
  console.log(out.join('\n'));
  await prisma.$disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
