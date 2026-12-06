# scrip

[![CI](https://github.com/M-2000-0/scrip/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/M-2000-0/scrip/actions/workflows/ci.yml)

TypeScript · ~165 lines of source · no dependencies, Node's built-in test runner

Money as BigInt minor units and a double-entry ledger that cannot lose or duplicate a posting.

**The failures it prevents:** `0.1 + 0.2` drift, webhook retries double-crediting an account, and journals whose rows do not sum to zero because two concurrent transfers interleaved a read and a write.

## Design

- **No floats.** Amounts are signed integer minor units (`bigint`). Parsing is strict: `"01"`, `"1e3"`, `"1,000"`, `"+1"`, and too many decimal places all throw. Scales are currency-specific (USD 2, JPY 0, BHD 3).
- **Zero-sum enforced.** A transaction whose postings do not sum to zero is rejected before any balance changes. A rejected transaction does not consume its idempotency key.
- **Idempotent.** Replaying an idempotency key returns `false` and changes nothing, so at-least-once delivery is safe.
- **Serialized.** `post()` queues onto a promise chain: concurrent callers apply one at a time, with no lock and no read/write interleaving. `allocate()` splits an amount without losing a minor unit.

## Quickstart

```ts
import { formatAmount, parseAmount, USD } from "./src/money.ts";
import { Ledger } from "./src/ledger.ts";

const price = parseAmount("19.99", USD); // 1999n
console.log(formatAmount(price, USD)); // "19.99"

const ledger = new Ledger(USD);
await ledger.post({
  idempotencyKey: "invoice-1",
  postings: [
    { account: "cash", amount: price },
    { account: "revenue", amount: -price },
  ],
});
console.log(ledger.total()); // 0n
```

## Tests

```sh
npm test
```

Coverage: parse/format round-trips across USD/JPY/BHD with a seeded fuzzer, precision beyond 2^53, invalid-input corpus, allocation conservation, unbalanced and empty transactions, key reuse, and 500 concurrent transfers plus a 1000-transaction random journal that must end with `total() === 0n`.

Status: passing — 12 tests on CI ([run history](https://github.com/M-2000-0/scrip/actions)).

---

Part of a ten-repo systems portfolio — [M-2000-0](https://github.com/M-2000-0). MIT licensed.
