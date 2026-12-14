// One-off: CSH-REC-1000069 (cash in place of PDC 1000069) was collected by the Al Ameen admin.
import prisma from '../../../server/lib/prisma';
(async () => {
  await prisma.$executeRawUnsafe(`ALTER TABLE fin_vouchers MODIFY COLUMN collected_by_employee_id VARCHAR(64) NULL`);
  const [u]: any[] = await prisma.$queryRaw`SELECT id, email FROM users WHERE email = 'alameenadmin@yopmail.com' LIMIT 1`;
  const n = await prisma.$executeRaw`UPDATE fin_vouchers SET collected_by_employee_id = ${`user:${u.id}`}, collected_by_name = ${`Admin (${u.email})`} WHERE voucher_number = 'CSH-REC-1000069'`;
  const v: any[] = await prisma.$queryRaw`SELECT voucher_number, collected_by_employee_id, collected_by_name FROM fin_vouchers WHERE voucher_number = 'CSH-REC-1000069'`;
  console.log('updated', n, JSON.stringify(v));
  await prisma.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });
