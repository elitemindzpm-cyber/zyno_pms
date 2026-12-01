// Registers the existing customer (Al Ameen) in tenant_organisations under its existing tenant id, so it shows
// in the super-admin Tenants list. Idempotent: does nothing if the row exists.
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
const ID = 'a0000000-0000-0000-0000-000000000001';
(async () => {
  const exists = await p.$queryRawUnsafe('select id from tenant_organisations where id = ?', ID);
  if (exists.length) { console.log('already registered'); return p.$disconnect(); }
  const admin = (await p.$queryRawUnsafe("select id from users where email='alameenadmin@yopmail.com'"))[0];
  await p.$executeRawUnsafe(
    `insert into tenant_organisations (id, tenant_key, name, legal_entity_name, primary_email, admin_name, admin_email, admin_user_id, plan, status)
     values (?, 'al-ameen', 'Al Ameen Real Estate', 'Al Ameen Real Estate', 'alameenadmin@yopmail.com', 'Al Ameen Admin', 'alameenadmin@yopmail.com', ?, 'Enterprise', 'Active')`,
    ID, admin?.id ?? null);
  console.log(await p.$queryRawUnsafe('select id, tenant_key, name, status, admin_user_id from tenant_organisations'));
  await p.$disconnect();
})();
