import assert from "node:assert/strict";
import test from "node:test";

import { USD } from "../src/money.ts";
import { Ledger, UnbalancedTransaction } from "../src/ledger.ts";

function transfer(key: string, from: string, to: string, amount: bigint) {
  return {
    idempotencyKey: key,
    postings: [
      { account: from, amount: -amount },
      { account: to, amount },
    ],
  };
}

test("rejects transactions that do not sum to zero", async () => {
  const ledger = new Ledger(USD);
  await assert.rejects(
    ledger.post({
      idempotencyKey: "bad",
      postings: [
        { account: "cash", amount: 100n },
        { account: "revenue", amount: -99n },
      ],
    }),
    UnbalancedTransaction,
  );
  assert.equal(ledger.total(), 0n);
  assert.equal(ledger.balance("cash"), 0n);
});

test("rejects empty transactions and non-bigint amounts", async () => {
  const ledger = new Ledger(USD);
  await assert.rejects(
    ledger.post({ idempotencyKey: "empty", postings: [] }),
    UnbalancedTransaction,
  );
  await assert.rejects(
    ledger.post({
      idempotencyKey: "float",
      postings: [
        { account: "a", amount: 1 as never },
        { account: "b", amount: -1 as never },
      ],
    }),
  );
});

test("a rejected transaction does not consume its idempotency key", async () => {
  const ledger = new Ledger(USD);
  await assert.rejects(
    ledger.post(transfer("key-1", "cash", "revenue", 0n).idempotencyKey
      ? {
          idempotencyKey: "key-1",
          postings: [
            { account: "cash", amount: 5n },
            { account: "revenue", amount: -4n },
          ],
        }
      : { idempotencyKey: "unused", postings: [] }),
  );
  const applied = await ledger.post(transfer("key-1", "cash", "revenue", 5n));
  assert.equal(applied, true);
  assert.equal(ledger.balance("cash"), -5n);
});

test("replaying a key is a no-op", async () => {
  const ledger = new Ledger(USD);
  assert.equal(await ledger.post(transfer("t1", "cash", "revenue", 250n)), true);
  assert.equal(await ledger.post(transfer("t1", "cash", "revenue", 250n)), false);
  assert.equal(ledger.balance("cash"), -250n);
  assert.equal(ledger.balance("revenue"), 250n);
});

test("concurrent posts are serialized, not lost", async () => {
  const ledger = new Ledger(USD);
  const posts = Array.from({ length: 500 }, (_, i) =>
    ledger.post(transfer(`t${i}`, "cash", "revenue", 100n)),
  );
  const results = await Promise.all(posts);
  assert.ok(results.every((applied) => applied));
  assert.equal(ledger.balance("cash"), -50000n);
  assert.equal(ledger.balance("revenue"), 50000n);
  assert.equal(ledger.total(), 0n);
});

test("random concurrent journal keeps the zero-sum invariant", async () => {
  const ledger = new Ledger(USD);
  const accounts = ["cash", "revenue", "expenses", "bank", "equity"];
  const posts = [];
  for (let i = 0; i < 1000; i++) {
    const from = accounts[i % accounts.length];
    const to = accounts[(i * 3 + 1) % accounts.length];
    if (from === to) {
      continue;
    }
    const amount = BigInt(1 + (i % 997));
    posts.push(ledger.post(transfer(`random-${i}`, from, to, amount)));
  }
  await Promise.all(posts);
  assert.equal(ledger.total(), 0n);
  for (const [account, balance] of ledger.journal()) {
    assert.equal(typeof balance, "bigint", account);
  }
});

test("posting to the same account twice nets to zero", async () => {
  const ledger = new Ledger(USD);
  const applied = await ledger.post({
    idempotencyKey: "self",
    postings: [
      { account: "cash", amount: 300n },
      { account: "cash", amount: -300n },
    ],
  });
  assert.equal(applied, true);
  assert.equal(ledger.balance("cash"), 0n);
});
