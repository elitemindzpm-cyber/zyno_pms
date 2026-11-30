import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyTenantAdapter } from '../../server/lib/legacy-tenant';

function run(path: string, body: any, resolve = (t: string) => t) {
  const req: any = { path, body };
  let sent: any;
  const res: any = { json(b: any) { sent = b; return this; } };
  legacyTenantAdapter(resolve)(req, res, () => {});
  return { req, send: (b: any) => { res.json(b); return sent; } };
}

test('legacy renter tenant_id maps to customer_id on finance tables', () => {
  const { req } = run('/fin_pdc_register/query', { where: { tenant_id: 'c1', OR: [{ tenant_id: 'c2' }] } });
  assert.deepEqual(req.body.where, { customer_id: 'c1', OR: [{ customer_id: 'c2' }] });
});

test('insert data: tenant_id becomes customer_id, existing customer_id wins', () => {
  assert.deepEqual(run('/fin_deposits/insert', { data: { tenant_id: 'c1', amount: 5 } }).req.body.data, { amount: 5, customer_id: 'c1' });
  assert.deepEqual(run('/fin_deposits/insert', { data: { tenant_id: 'x', customer_id: 'c9' } }).req.body.data, { customer_id: 'c9' });
});

test('responses mirror customer_id into tenant_id for legacy readers', () => {
  const { send } = run('/payments/query', { where: {} });
  assert.deepEqual(send({ data: [{ id: 1, customer_id: 'c1', tenant_id: 'ORG' }], error: null }).data, [{ id: 1, customer_id: 'c1', tenant_id: 'c1' }]);
});

test('other tables are untouched', () => {
  const { req } = run('/units/query', { where: { tenant_id: 'keep' } });
  assert.deepEqual(req.body.where, { tenant_id: 'keep' });
});
