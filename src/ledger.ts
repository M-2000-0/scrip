import type { Currency } from "./money.ts";
import { InvalidAmount } from "./money.ts";

export interface Posting {
  account: string;
  /** Signed minor units. Negative is a credit, positive is a debit. */
  amount: bigint;
}

export interface Transaction {
  /** Replaying the same key is a no-op: webhook retries cannot double-post. */
  idempotencyKey: string;
  postings: Posting[];
}

export class UnbalancedTransaction extends Error {}
export { InvalidAmount };

export class Ledger {
  readonly currency: Currency;
  private readonly balances = new Map<string, bigint>();
  private readonly seen = new Set<string>();
  // Every mutation runs on this chain, so concurrent callers are serialized
  // without a lock and without interleaving reads and writes.
  private chain: Promise<void> = Promise.resolve();

  constructor(currency: Currency) {
    this.currency = currency;
  }

  balance(account: string): bigint {
    return this.balances.get(account) ?? 0n;
  }

  total(): bigint {
    let sum = 0n;
    for (const value of this.balances.values()) {
      sum += value;
    }
    return sum;
  }

  journal(): Map<string, bigint> {
    return new Map(this.balances);
  }

  /** Resolves true when applied, false when the key was already seen. */
  post(transaction: Transaction): Promise<boolean> {
    const run = this.chain.then(() => this.apply(transaction));
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private apply(transaction: Transaction): boolean {
    if (this.seen.has(transaction.idempotencyKey)) {
      return false;
    }
    if (transaction.postings.length === 0) {
      throw new UnbalancedTransaction("transaction has no postings");
    }

    let sum = 0n;
    for (const posting of transaction.postings) {
      if (typeof posting.amount !== "bigint") {
        throw new InvalidAmount("amount must be a bigint of minor units");
      }
      if (posting.account.length === 0) {
        throw new UnbalancedTransaction("posting has an empty account");
      }
      sum += posting.amount;
    }
    if (sum !== 0n) {
      throw new UnbalancedTransaction(
        `transaction ${transaction.idempotencyKey} does not sum to zero: ${sum}`,
      );
    }

    for (const posting of transaction.postings) {
      this.balances.set(
        posting.account,
        this.balance(posting.account) + posting.amount,
      );
    }
    this.seen.add(transaction.idempotencyKey);
    return true;
  }
}
