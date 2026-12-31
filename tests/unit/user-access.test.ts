import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPage, filterNavModules, navKey } from '../../src/lib/user-access';
import { areaOfKey, areasForRequest, areasOf, parseKeys } from '../../server/lib/user-access';

const item = (to: string, label: string, tab?: string) => ({ to, label, ...(tab ? { search: { tab } } : {}) });
const menu = [
  { module: 'Portfolio', groups: [{ group: 'Overview', items: [item('/admin', 'Dashboard'), item('/admin/properties', 'Properties')] }] },
  { module: 'Finance', groups: [{ group: 'Banking', items: [item('/admin/finance', 'Bank', 'bank'), item('/admin/finance', 'Ledger', 'general_ledger')] }] },
];

test('a user without a saved list keeps the whole menu and every page', () => {
  assert.equal(filterNavModules(menu, null), menu);
  assert.deepEqual(checkPage(menu, null, '/admin/anything'), { allowed: true });
});

test('the menu keeps only ticked items and drops empty modules', () => {
  const out = filterNavModules(menu, ['/admin/finance?tab=bank']);
  assert.deepEqual(out.map((m) => m.module), ['Finance']);
  assert.deepEqual(out[0].groups[0].items.map(navKey), ['/admin/finance?tab=bank']);
  assert.deepEqual(filterNavModules(menu, []), []);
});

test('pages: ticked tabs open, unticked and unlisted tabs do not', () => {
  const mine = ['/admin/finance?tab=bank'];
  assert.equal(checkPage(menu, mine, '/admin/finance', 'bank').allowed, true);
  assert.equal(checkPage(menu, mine, '/admin/finance', 'general_ledger').allowed, false);
  assert.equal(checkPage(menu, mine, '/admin/finance', 'contra_entry').allowed, false);
  assert.equal(checkPage(menu, mine, '/admin/properties').allowed, false);
  assert.equal(checkPage(menu, mine, '/prop-mgr/finance', 'bank').allowed, false);   // another console
});

test('pages opened without a tab go to the first one the user has', () => {
  const mine = ['/admin/finance?tab=general_ledger'];
  const to = { allowed: false, redirect: { to: '/admin/finance', tab: 'general_ledger' } };
  assert.deepEqual(checkPage(menu, mine, '/admin/finance'), to);
  assert.deepEqual(checkPage(menu, mine, '/admin'), to);
  assert.deepEqual(checkPage(menu, [], '/admin'), { allowed: false });
});

test('detail pages follow the menu item they are opened from', () => {
  assert.equal(checkPage(menu, ['/admin/properties'], '/admin/manage/123').allowed, true);
  assert.equal(checkPage(menu, ['/admin'], '/admin/manage/123').allowed, false);
  assert.equal(checkPage(menu, ['/admin'], '/admin/users').allowed, false);
});

test('server: menu items belong to areas', () => {
  assert.equal(areaOfKey('/admin/finance?tab=bank'), 'finance');
  assert.equal(areaOfKey('/finance?tab=bank'), 'finance');
  assert.equal(areaOfKey('/finance/procurement?tab=inbox'), 'procurement');
  assert.equal(areaOfKey('/finance/ess?tab=leaves'), 'ess');
  assert.equal(areaOfKey('/admin'), null);
});

test('server: changes need an area, reads and shared endpoints do not', () => {
  const may = (keys: string[], method: string, path: string) => {
    const need = areasForRequest(method, path);
    const mine = areasOf(keys);
    return !need || need.some((a) => mine.has(a));
  };
  const hr = ['/admin/hrms?tab=employees'];
  assert.equal(may(hr, 'POST', '/api/db/employees/update'), true);
  assert.equal(may(hr, 'POST', '/api/db/proc_purchase_orders/update'), false);
  assert.equal(may(hr, 'POST', '/api/db/PROC_purchase_orders/UPDATE'), false);
  assert.equal(may(hr, 'POST', '/api/db/proc%5Fpurchase_orders/update'), false);
  assert.equal(may(hr, 'POST', '/api/db/leases/update'), false);
  assert.equal(may(hr, 'POST', '/api/db/leases/query'), true);
  assert.equal(may(hr, 'GET', '/api/leases'), true);
  assert.equal(may(hr, 'POST', '/api/procurement/orders'), false);
  assert.equal(may([], 'POST', '/api/auth/change-password'), true);
  assert.equal(may(hr, 'POST', '/api/maintenance/material-requests'), false);
  assert.equal(may(['/admin/procurement?tab=grn'], 'POST', '/api/maintenance/material-requests/release'), true);
  assert.equal(may([], 'POST', '/api/period-locks/close'), true);
  assert.equal(may([], 'POST', '/api/workflows/documents/PURCHASE_ORDER/1/approve'), true);
  assert.equal(may([], 'POST', '/api/db/anything_new/insert'), false);
  // Leasing collects rent, so it still posts to the ledger.
  assert.equal(may(['/admin/leases?tab=signatures'], 'POST', '/api/db/fin_vouchers/insert'), true);
});

test('server: no record means no limit, an unreadable record means no access', () => {
  assert.equal(parseKeys(null), null);
  assert.deepEqual(parseKeys('{broken'), []);
  assert.deepEqual(parseKeys('["/admin"]'), ['/admin']);
});
