# Will my Testnet contract instance stay live until review?

Choose the **end of your review period** as the target. If the current lifetime looks short, check extension options while there are still live ledgers left. After expiry, [restoration may be possible](https://developers.stellar.org/docs/build/guides/storage/choosing-the-right-storage), including during a suitably prepared invocation.

OrbitProof reads the **contract instance only**. Wasm code, separate storage entries and dependent contracts can have different lifetimes. A live instance cannot guarantee a successful call. A [Testnet reset](https://developers.stellar.org/docs/networks) can remove the deployment entirely.

## Check a public contract

Use a deployed Testnet contract ID and a future ISO timestamp with `Z` or a numeric offset such as `+09:00`. The report uses UTC. From the repository root with Node.js 22+ and PowerShell, try Stellar's [native XLM contract](https://developers.stellar.org/docs/learn/fundamentals/stellar-data-structures/assets).

```powershell
$target = Read-Host 'Review ends at (YYYY-MM-DDTHH:mm:ssZ)'
node contract-check.mjs CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC $target
```

Replace the ID with your own to check your deployment. In a browser or Node ES module, pass the same two strings to the shared [inspector](contract.mjs).

```js
import { inspectContract } from './contract.mjs';
const report = await inspectContract(contractId, targetISO);
console.log(report.status, report.advice);
```

No packages, credentials or wallet are required. The two JSON-RPC reads go to `https://soroban-testnet.stellar.org`. The node sees the public instance key. The target stays local. OrbitProof never signs, simulates, submits, extends or restores anything during this check.

## Decide what to do

Read `status` and `advice` first. Keep the JSON with the time of the check and rerun it near the review.

| Status | CLI exit | Next step |
| --- | --- | --- |
| `likely-live` | 0 | Your target precedes the early estimate. Check code and required storage separately. |
| `uncertain` | 3 | Your target lies in the estimated window. Consider a longer lifetime before relying on the instance. |
| `at-risk` | 2 | Even the late estimate falls on or before your target, or the last live ledger has closed. Review extension or restoration options now. |
| `expired` | 2 | The RPC reports archival or a past last live ledger. Check restoration before the review. |
| `unknown` | 3 | Inspect `instance.status`, `instance.error` and `timing.error`. Confirm the deployment, clock and network, then retry. |

Invalid input rejects the module call and exits the CLI with code 1. A valid call returns a JSON-serializable observation even when a network read fails. `null` means the value is unavailable or inapplicable. The report is unsigned.

## Verify the observation

1. The inspector checks the uppercase 56-character ID, contract version and checksum locally using [SEP-23](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0023.md). This verifies the encoding only. It constructs the [persistent instance key](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0046-05.md) and reports its Base64 XDR as `instance.key`.
2. [getLedgerEntries](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getLedgerEntries) reads that single key. For a positive `liveUntilLedgerSeq`, the last live ledger is inclusive. Subtract the same response's `latestLedger` to count future live ledgers, with a floor of zero. A positive difference means `live`. Equality means `last-ledger` because that ledger has already closed. A smaller positive last live ledger means `expired`.
3. A literal **`liveUntilLedgerSeq: 0`** on the returned instance is the archival marker. [Stellar Core](https://github.com/stellar/stellar-core/blob/8815ef1a508f28225e05ad1f494328bf05d66488/docs/software/commands.md#L756-L758) specifies the marker, [Stellar RPC](https://github.com/stellar/stellar-rpc/blob/e50c59040926477f27d0438107c1f02ced53dc02/cmd/stellar-rpc/internal/methods/get_ledger_entries.go#L208) passes the field through and [Stellar's lifetime guide](https://developers.stellar.org/docs/build/guides/archival/keep-data-alive) explains how to interpret it. The report keeps that zero, sets `instance.status` to `archived` and leaves the remaining count and estimate null. The original expiry time is unknown.
4. An empty entries array means `not-found`. A matching entry with no lifetime means `no-ttl`. An unreadable response or unexpected key means `unavailable`. None of these establishes archival or proves that a contract never existed.

### How the time range is calculated

[getHealth](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getHealth) supplies two ledger numbers and their close times. `timing.secondsPerLedger` is elapsed seconds divided by **latest minus oldest**. The window spans one fewer interval than the number of ledger closes. The retention window itself says nothing about instance expiry.

The two reads can have different latest ledgers. Anchor the projection to the health response's own close time and project the first ledger **after** the last live one.

```text
steps = instance.liveUntilLedgerSeq + 1 - timing.latestLedger
estimated close = timing.latestClose + steps × seconds per ledger
```

`estimate.expectedISO` uses the observed mean. `earliestISO` and `latestISO` use 90% and 110% of that interval. These are illustrative speed changes. The range has no statistical confidence level and the actual close may fall outside it. A change to the TTL also changes the answer.

OrbitProof withholds the projection if the timing read is unhealthy, the latest close differs from the local clock by over a minute, the two ledger tips differ by more than a minute at the measured pace, or the projected window has already passed. Current ledger evidence remains available separately.

### Three public readings

On 2026-12-28 from 04:33:56 to 04:33:57 UTC, the Testnet node reported ledger **6,481,755** for all three lookups below. The health window ran from ledger 6,360,796 to 6,481,755 over 604,800 seconds, about 5.00004 seconds per interval. Rerun the check to see current values.

| Stellar example | Contract ID | Instance reading at that ledger |
| --- | --- | --- |
| [Native XLM](https://developers.stellar.org/docs/learn/fundamentals/stellar-data-structures/assets) | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | Live through ledger 9,588,469 |
| [Hello World deployment](https://developers.stellar.org/docs/build/guides/conventions/verify-deployed-contract) | `CAWCW3S6D3RRP43ED2QE64RZDKRJRXFZLWCGJXGIGWZA53MIYOT6CGNT` | Archived, field value 0 |
| [CLI manual](https://developers.stellar.org/docs/tools/cli/stellar-cli) | `CCR6QKTWZQYW6YUJ7UP7XXZRLWQPFRV6SWBLQS4ZQOSAF4BOUD77OTE2` | No instance returned |
