import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContractData } from '../../src/lib/qatar-lease-contract';

const contract = (extra: Record<string, unknown>) => buildContractData({
  tenantName: 'Sample Tenant', unit: 'A-1', property: 'Sample', monthlyRent: 7015,
  startDate: '2027-01-01', endDate: '2027-12-31', ...extra,
} as any) as any;

test('a one-month deposit shows the actual amount in English and Arabic', () => {
  const d = contract({ securityDepositAmount: 7015 });
  assert.match(d.depositClauseEn, /One month rent \(Qr 7,015\/-\) for security deposit/);
  assert.match(d.depositClauseAr, /شهر واحد \(7,015 ريال قطري\) كضمان/);
});

test('the collected deposit and the balance are printed in both languages', () => {
  const paid = contract({ securityDepositAmount: 7015, depositReceivedAmount: 7015 });
  assert.match(paid.depositClauseEn, /\(received Qr 7,015\/- as deposit\)/);
  assert.match(paid.depositClauseAr, /\(تم استلام 7,015 ريال قطري كوديعة\)/);
  const topUp = contract({ securityDepositAmount: 7015, depositReceivedAmount: 6000, depositBalanceDue: 1015, depositAlreadyReceived: true });
  assert.match(topUp.depositClauseEn, /already received Qr 6,000\/- as deposit; balance to be collected Qr 1,015\/-/);
  assert.match(topUp.depositClauseAr, /6,000 ريال قطري كوديعة؛ الرصيد المطلوب تحصيله 1,015 ريال قطري/);
});

test('a deposit that is not a whole month, or none, is stated as it is', () => {
  assert.match(contract({ securityDepositAmount: 5000 }).depositClauseEn, /a security deposit of Qr 5,000\/-/);
  assert.match(contract({ securityDepositAmount: 5000 }).depositClauseAr, /تأمين قدره 5,000 ريال قطري/);
  assert.match(contract({ securityDepositAmount: 0 }).depositClauseEn, /No security deposit is payable/);
});
