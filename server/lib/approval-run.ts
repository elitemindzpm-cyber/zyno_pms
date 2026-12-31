// server/lib/approval-run.ts
// Runs a normal handler (supplier invoice, supplier payment, new lease) inside an approval:
//  - as a trial, everything it wrote is rolled back, which checks the entry before it is sent for approval;
//  - as the final approval, the decision is saved in the same database transaction as the entry itself, so an
//    entry can never post twice or post without its approval.
// txn() in prisma.ts applies it to the first transaction the handler opens.
import { AsyncLocalStorage } from 'node:async_hooks';
import { HttpError } from './errors';

export interface ApprovalRun {
  trial: boolean;
  before?: (tx: any) => Promise<void>;
  after?: (tx: any, result: any) => Promise<void>;
  /** Total of the first voucher posted. */
  amount?: number;
  voucherNumber?: string;
  used?: boolean;
  committed?: boolean;
}

const store = new AsyncLocalStorage<ApprovalRun>();
export const approvalRun = () => store.getStore();
export const inApprovalRun = () => !!store.getStore();
export const runApproval = <T>(run: ApprovalRun, fn: () => Promise<T>) => store.run(run, fn);

/** Ends a successful trial: thrown inside the transaction so that it is rolled back. */
export class TrialPassed extends HttpError {
  constructor() { super(299, 'Trial passed'); }
}

export function withApproval(fn: (tx: any) => Promise<any>): { body: (tx: any) => Promise<any>; done: () => void } {
  const run = store.getStore();
  if (!run || run.used) return { body: fn, done: () => {} };
  run.used = true;
  return {
    body: async (tx) => {
      await run.before?.(tx);
      const result = await fn(tx);
      if (run.trial) throw new TrialPassed();
      await run.after?.(tx, result);
      return result;
    },
    done: () => { run.committed = true; },
  };
}
