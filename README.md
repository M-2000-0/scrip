# scrip

[![CI](https://github.com/M-2000-0/scrip/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/M-2000-0/scrip/actions/workflows/ci.yml)

Money that is exact, and a ledger that keeps its books. Two small TypeScript
modules, zero dependencies, run directly by Node.

## Scope (30-second read)

| | |
|---|---|
| **Guarantees** | Amounts are represented as signed `bigint` minor units (no float parsing/math). `post()` applies a transaction only when its postings sum to zero, enforces idempotency by key, and serializes mutations through one in-process promise chain so concurrent callers cannot interleave partial state. |
| **Assumes** | Single-currency ledger (amounts are in the ledger's configured currency/scale). Callers provide stable idempotency keys for at-least-once delivery. Amounts are already expressed in minor units at the currency's declared scale. |
| **Non-goals** | Not a full general-ledger/accounting system: no FX conversion, tax/rounding policy engine, persistence, cross-process/distributed coordination, append-only audit journal, or multi-currency balancing. Idempotency keys are in-memory for the life of the `Ledger` instance. |

## Why this exists

I kept meeting the same two bugs in money code.

**Floats lie.** `0.1 + 0.2` is `0.30000000000000004`, and cents quietly stop
reconciling after a few thousand operations. `scrip` never builds a `number`
from an amount. `parseAmount` returns a signed `bigint` of minor units (cents,
pence, fils) and `formatAmount` turns that back into a decimal string.

**Retries and races corrupt the books.** A payment webhook delivered twice must
not post twice, and two transfers that interleave a read and a write must not
leave a journal that fails to sum to zero. Every mutation here goes through one
promise chain, and every transaction is checked for a zero sum and guarded by an
idempotency key.

## Quickstart

```ts
import { formatAmount, parseAmount, USD } from "./src/money.ts";
import { Ledger } from "./src/ledger.ts";

const price = parseAmount("19.99", USD); // 1999n
formatAmount(price, USD); // "19.99"

const ledger = new Ledger(USD);
const post = {
  idempotencyKey: "invoice-1",
  postings: [
    { account: "cash", amount: price },
    { account: "revenue", amount: -price },
  ],
};
await ledger.post(post); // true  - applied
await ledger.post(post); // false - same key, nothing changes
ledger.total(); // 0n
```

The modules are also exposed as package subpaths, so once installed you can
`import { parseAmount, USD } from "scrip/money"` and
`import { Ledger } from "scrip/ledger"`.

## Money: what the parser accepts

The grammar is deliberately dull: an optional `-`, then digits, then an optional
`.` and more digits. That is all.

- Accepted: `"0"`, `"19.99"`, `"-12.30"`, `"1.234"` (in a 3-place currency).
- Rejected with `InvalidAmount`: `""`, `" "`, `"\t"`, `"+1"`, `"1."`, `"0."`,
  `".5"`, `"-"`, `"01"` and `"00"` (leading zeros), `"1e3"` (exponents),
  `"1,000"` (separators), `"1_0"`, `"1.2.3"`, non-breaking spaces, and unicode
  digits such as `"１２３"`.

The scale comes from the currency: `USD` and `EUR` take two places, `JPY` takes
none, `BHD` takes three. Asking for more places than the currency has is an
error, never silent rounding. Values pass through untouched far past
`Number.MAX_SAFE_INTEGER` — `"9007199254740993.99"` round-trips exactly.

`allocate(minor, n)` splits an amount into `n` shares that sum back to the
original. The remainder is handed out one unit at a time to the earliest shares,
and negative amounts behave symmetrically:

```ts
allocate(10n, 3);  // [4n, 3n, 3n]
allocate(-10n, 3); // [-4n, -3n, -3n]
```

## Ledger: what it refuses to do

- **Post a transaction that does not sum to zero.** The check runs before any
  balance is touched, so a rejected transaction is a no-op. It also does not
  consume its idempotency key, so a corrected retry can reuse it.
- **Apply the same key twice.** Replaying a key returns `false` and changes
  nothing, which is what makes at-least-once delivery safe.
- **Let concurrent callers interleave.** `post()` appends to a promise chain, so
  transactions are applied one at a time. A rejection is isolated and does not
  stall the queue behind it.
- **Expose half a transaction.** Validation completes before the first balance is
  written, and `balance`/`total`/`journal` read only committed state.

## Deliberate limits

- It keeps balances per account, not an append-only list of postings. This is a
  live ledger, not an audit archive.
- Idempotency keys live in memory for the lifetime of the `Ledger`. There is no
  persistence, eviction, or cross-process coordination.
- Amounts are decimal only, and only to the currency's scale. There is no
  interest math, rounding policy, or currency conversion.
- Single-currency by design: a zero-sum check is only meaningful when every posting is in the same unit/scale.

## Tests

```sh
npm test
```

Node's built-in test runner, Node 24, still no dependencies. The suite locks
down the strict parser (including unicode digits and negative zero), format and
parse round-trips for positive, negative, and zero amounts across
USD/EUR/JPY/BHD, precision past 2^53, allocation conservation for uneven and
negative splits, the ledger's zero-sum and idempotency rules, and concurrency:
500 simultaneous transfers, 25 concurrent posts sharing one key (exactly one
must land), and a 600-post mix of valid and invalid transactions whose
per-account balances are checked against the expected sum.

24 tests, all green.

Proof artifacts: [CI runs](https://github.com/M-2000-0/scrip/actions/workflows/ci.yml) · [tests](https://github.com/M-2000-0/scrip/tree/main/test) · [src](https://github.com/M-2000-0/scrip/tree/main/src).

MIT licensed — see [LICENSE](LICENSE).
