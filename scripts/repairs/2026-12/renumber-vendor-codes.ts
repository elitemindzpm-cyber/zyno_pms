/**
 * Renumber vendor codes in creation order: VND-0001, VND-0002 ... (they were random 4-digit numbers).
 * No other table stores a vendor code. Dry run by default; APPLY=1 writes.
 */
import prisma from '../../../server/lib/prisma';
(async () => {
  const apply = process.env.APPLY === '1';
  const rows: any[] = await prisma.$queryRawUnsafe(`select id, code, name from fin_vendors order by id`);
  await prisma.$transaction(async (tx: any) => {
    // Park on temporary codes first so a new code never collides with an old one.
    if (apply) for (const r of rows) await tx.$executeRawUnsafe(`update fin_vendors set code=? where id=?`, `TMP-${r.id}`, r.id);
    let i = 1;
    for (const r of rows) {
      const next = `VND-${String(i++).padStart(4, '0')}`;
      console.log(`${r.code} -> ${next}  ${r.name}`);
      if (apply) await tx.$executeRawUnsafe(`update fin_vendors set code=? where id=?`, next, r.id);
    }
  });
  console.log(apply ? 'APPLIED' : 'DRY RUN');
  await prisma.$disconnect();
})();
