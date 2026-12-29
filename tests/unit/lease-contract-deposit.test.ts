import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContractData, leaseDepositFacts } from '../../src/lib/qatar-lease-contract';

const contract = (extra: Record<string, unknown>) => buildContractData({
  tenantName: 'Sample Tenant', unit: 'A-1', property: 'Sample', monthlyRent: 7015,
  startDate: '2027-01-01', endDate: '2027-12-31', ...extra,
} as any) as any;

test('a one-month deposit shows the actual amount in English and Arabic', () => {
  const d = contract({ securityDepositAmount: 7015 });
  assert.match(d.depositClauseEn, /One month rent \(i\.e\. Qr 7015\/-\) for security deposit/);
  assert.match(d.depositClauseAr, /شهر واحد \(7015 ريال قطري\) كضمان/);
});

test('a renewal prints only the received deposit, even when it is less than the agreed amount', () => {
  const paid = contract({ isRenewal: true, securityDepositAmount: 7015, depositReceivedAmount: 7015 });
  assert.match(paid.depositClauseEn, /\(received Qr 7015\/- as deposit\)/);
  assert.match(paid.depositClauseAr, /\(تم استلام 7015 ريال قطري كوديعة\)/);
  const topUp = contract({ securityDepositAmount: 7015, isRenewal: true, depositReceivedAmount: 6000 });
  assert.match(topUp.depositClauseEn, /\(received Qr 6000\/- as deposit\)/);
  assert.doesNotMatch(topUp.depositClauseEn, /balance/);
  assert.match(topUp.depositClauseAr, /\(تم استلام 6000 ريال قطري كوديعة\)/);
  assert.doesNotMatch(topUp.depositClauseAr, /الرصيد/);
});

test('a deposit that is not a whole month, or none, is stated as it is', () => {
  assert.match(contract({ securityDepositAmount: 5000 }).depositClauseEn, /a security deposit of Qr 5000\/-/);
  assert.match(contract({ securityDepositAmount: 5000 }).depositClauseAr, /تأمين قدره 5000 ريال قطري/);
  assert.match(contract({ securityDepositAmount: 0 }).depositClauseEn, /No security deposit is payable/);
});

const clause = (lease: any, leases: any[] = []) => {
  const d = buildContractData({ ...lease, ...leaseDepositFacts(lease, leases) });
  return { en: d.depositClauseEn, ar: d.depositClauseAr };
};
const term = { startDate: "2026-02-01", endDate: "2027-01-31" };
const old = { id: "L-1", reservationId: "uuid-1", monthlyRent: 7500, securityDeposit: 7500, utilityDeposit: 2000, startDate: "2025-02-01", endDate: "2026-01-31" };

test("new contract states the deposit amount, collected or not", () => {
  for (const depositCollected of [false, true]) {
    const c = clause({ ...term, id: "N", monthlyRent: 5800, securityDeposit: 5800, utilityDeposit: 2000, depositCollected });
    assert.equal(c.en, "In addition, One month rent (i.e. Qr 5800/-) for security deposit and Qr 2000/- for Electricity / water deposit to be paid by the Tenant, which are refundable at the end of Tenancy.");
    assert.match(c.ar!, /شهر واحد \(5800 ريال قطري\) كضمان و 2000 ريال قطري/);
  }
});

test("renewal states the total deposit received, including the electricity / water deposit of the earlier lease", () => {
  const expected = "In addition, One month rent for security deposit and Qr 2000/- for Electricity / water deposit to be paid by the Tenant, which are refundable at the end of Tenancy (received Qr 9500/- as deposit).";
  const renewal = { ...term, id: "L-2", previousLeaseId: "uuid-1", monthlyRent: 5100, securityDeposit: 7500, utilityDeposit: 0 };
  assert.equal(clause(renewal, [renewal, old]).en, expected);
  assert.equal(clause({ ...renewal, depositCollected: true }, [old]).en, expected);
  assert.equal(clause({ ...renewal, previousLeaseId: undefined, renewalOf: "L-1" }, [old]).en, expected);
  assert.match(clause(renewal, [old]).ar!, /تم استلام 9500 ريال قطري كوديعة/);
  // second renewal: the first renewal has no electricity / water deposit saved
  const second = { ...renewal, id: "L-3", previousLeaseId: "L-2" };
  assert.equal(clause(second, [second, renewal, old]).en, expected);
});

test("renewal with an increased deposit states what was received and no balance", () => {
  const renewal = { ...term, id: "L-2", previousLeaseId: "uuid-1", monthlyRent: 8000, securityDeposit: 8000 };
  assert.match(clause(renewal, [old]).en!, /\(received Qr 9500\/- as deposit\)\./);
  assert.match(clause({ ...renewal, depositCollected: true }, [old]).en!, /\(received Qr 10000\/- as deposit\)/);
});

test("no deposit, and a renewal whose earlier lease is not on file", () => {
  assert.match(clause({ ...term, monthlyRent: 5000, securityDeposit: 0 }).en!, /^No security deposit is payable/);
  assert.match(clause({ ...term, previousLeaseId: "gone", monthlyRent: 5000, securityDeposit: 5000 }).en!, /One month rent \(i\.e\. Qr 5000\/-\)/);
});

test("an electricity / water deposit found only in the deposit register is printed", () => {
  const row = (lease_id: string, deposit_type: string, amount: string, status = "Active") => ({ lease_id, deposit_type, amount, status });
  const fresh = { ...term, id: "N", reservationId: "uuid-n", monthlyRent: 5800, securityDeposit: 5800, utilityDeposit: 0 };
  const facts = leaseDepositFacts(fresh, [], [row("uuid-n", "KAHRAMAA", "2000"), row("uuid-n", "KAHRAMAA", "500", "Refunded"), row("other", "KAHRAMAA", "900")]);
  assert.equal(facts.electricityWaterDeposit, 2000);
  const renewal = { ...term, id: "L-2", previousLeaseId: "uuid-1", monthlyRent: 5100, securityDeposit: 7500 };
  const held = leaseDepositFacts(renewal, [{ ...old, securityDeposit: 0, utilityDeposit: 0 }], [row("uuid-1", "SECURITY", "7500"), row("uuid-1", "KAHRAMAA", "2000")]);
  assert.equal(held.depositReceivedAmount, 9500);
});

test("a renewal whose earlier deposit was never recorded does not claim an amount received", () => {
  const renewal = { ...term, id: "L-2", previousLeaseId: "uuid-1", monthlyRent: 5500, securityDeposit: 5700 };
  const facts = leaseDepositFacts(renewal, [{ ...old, securityDeposit: 0, utilityDeposit: 0 }]);
  assert.equal(facts.isRenewal, true);
  assert.equal(facts.depositReceivedAmount, 0);
  const entered = buildContractData({ ...renewal, ...facts, electricityWaterDeposit: 2000, depositReceivedAmount: 9500 });
  assert.match(entered.depositClauseEn!, /One month rent for security deposit and Qr 2000\/- .*\(received Qr 9500\/- as deposit\)/);
});

test('the signature block keeps W.L.L in capitals', () => {
  assert.equal(contract({ landlordNameEn: 'M/s. AL AMEEN REAL ESTATE W.L.L' }).landlordSignNameEn, 'Al Ameen Real Estate W.L.L');
});

test('the tenant signature name keeps company initials in capitals', () => {
  const sign = (tenantName: string) => contract({ tenantName }).tenantSignNameEn;
  assert.equal(sign('SAMPLE TRADING W.L.L'), 'Sample Trading W.L.L');
  assert.equal(sign('sample services (s.p.c) wll'), 'Sample Services (S.P.C) WLL');
  assert.equal(sign('Mr. SAMPLE TENANT'), 'Mr. Sample Tenant');
  assert.equal(sign('M/s SAMPLE S P A'), 'M/s Sample S P A');
});
