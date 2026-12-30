// Which ledger accounts an asset category depreciates into: 51106xxx (expense) and 11200xxx (accumulated), same suffix.
const RULES: Array<[RegExp, string]> = [
  [/furniture|fixture/i, '002'],
  [/kitchen/i, '004'],
  [/appliance/i, '005'],
  [/software/i, '006'],
  [/sport|gym/i, '007'],
  [/cctv/i, '009'],
  [/access control/i, '010'],
  [/vehicle/i, '011'],
  [/office|^it\b|computer|laptop/i, '003'],
  [/hvac|electrical|machin/i, '001'],
];

/** Categories with no account of their own (Staff, tools, anything new) go to Tools And Equipment (008). */
export function depreciationAccountsFor(category: unknown): { expense: string; accumulated: string } {
  const name = String(category || '').trim();
  const suffix = RULES.find(([re]) => re.test(name))?.[1] ?? '008';
  return { expense: `51106${suffix}`, accumulated: `11200${suffix}` };
}
