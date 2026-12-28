# Which Testnet lifetime should I check first?

Choose the time you need the deployment to stay live through. A submission deadline may be earlier than the end of a review. Check the **instance** and its **Wasm code** against the same target. They can have different lifetimes, and several instances can share the same [code entry](https://developers.stellar.org/docs/build/guides/archival/keep-data-alive). A built-in Stellar Asset Contract needs only the instance check here.

OrbitProof does not check other storage, dependencies or execution. A short lifetime may allow an extension or [restoration](https://developers.stellar.org/docs/build/guides/storage/choosing-the-right-storage). A [Testnet reset](https://developers.stellar.org/docs/networks) can remove the deployment entirely.

The separate [OrbitProof receipt](README.md#orbitproof-receipt-for-revision-d704e0a) records source revision `d704e0a`. It provides no evidence of a contract deployment or its lifetime.

## Check a public contract

Use a deployed Testnet contract ID and a future ISO timestamp with `Z` or a numeric offset such as `+09:00` for a forecast. The report uses UTC. From the repository root with Node.js 22+ and PowerShell, try Stellar's [native XLM contract](https://developers.stellar.org/docs/learn/fundamentals/stellar-data-structures/assets) with a target seven days from now.

```powershell
$target = node -p 'new Date(Date.now() + 7 * 86400000).toISOString()'
node contract-check.mjs --review CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC $target
```

Replace the ID with your own to check your deployment. In a browser or Node ES module, pass the same two strings to the shared [inspector](contract.mjs).

```js
import { inspectContract } from './contract.mjs';
const report = await inspectContract(contractId, targetISO);
console.log(report.reviewStatus, report.reviewFirst);
console.log(report.status, report.advice);
console.log(report.code.status, report.code.advice);
```

No packages, credentials or wallet are required. The Testnet RPC at `https://soroban-testnet.stellar.org` receives a health request and the public instance key. Only a direct Wasm reference triggers a third request for its code key. The target stays local. OrbitProof never signs, simulates, submits, extends or restores anything during this check.

## Decide what to do

Read **`reviewStatus`** for the target and **`reviewFirst`** for the entry to inspect first. Keep the JSON and rerun the check near your target.

- `instance` or `code` identifies the earlier last live ledger. An archived entry takes priority over a live one. A built-in asset always points to `instance`.
- `both` means the lifetimes match or neither entry has any future live ledgers. Two archived entries reveal no expiry order.
- `unknown` means the lifetimes could not be compared. Check `instance.error`, `code.error` and `timing.error`. A known risk on one side still appears in `reviewStatus`.

With **`--review`**, the CLI exits according to `reviewStatus`. The original two-argument command, `node contract-check.mjs CONTRACT_ID TARGET_ISO`, exits according to the instance's `status`. Both print the same report structure. The top-level `status`, `advice` and `estimate` always describe the instance. Their counterparts under `code` describe the Wasm entry.

**If the target has passed**, including during the reads, both CLI modes print the current observation and exit with code **1**. The original instant stays in `targetISO`. Both `status` and `reviewStatus` are `target-passed`, as is `code.status` for a returned code entry. Both estimates are null. Read `instance.status` and `code.entry.status` (when present) for current state. These readings cannot establish past availability. On the page, **Check next 7 days** starts a new forecast for the same ID.

For future targets, a built-in asset (`code.kind = asset`) has `code.status` set to `not-required` and `reviewStatus` takes the instance verdict. Otherwise, use the first applicable row below, starting with either entry. Only two positive assessments produce `likely-live`.

| Status | CLI exit | Next step |
| --- | --- | --- |
| `expired` | 2 | The RPC reports archival or a past last live ledger. Check restoration options. |
| `at-risk` | 2 | The last live ledger has closed or even the late estimate falls on or before the target. Check extension or restoration options now. |
| `unknown` | 3 | Evidence is incomplete. Confirm the deployment, clock and network, then retry. |
| `uncertain` | 3 | The target lies in an estimated expiry window. Consider a longer lifetime. |
| `likely-live` | 0 | The target precedes the early estimate for every required entry. Check other required storage separately. |

Invalid input rejects the module call and exits the CLI with code 1 without a report. A failed code read leaves the instance diagnosis available. `null` means the value is unavailable or inapplicable. The report is unsigned.

## Verify the observation

1. The inspector checks the uppercase 56-character ID, contract version and checksum locally using [SEP-23](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0023.md). This verifies the encoding only. It constructs the [persistent instance key](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0046-05.md) and reports its Base64 XDR as `instance.key`.
2. [getLedgerEntries](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getLedgerEntries) reads one key at a time. The inspector checks the returned key, then the address, instance key and durability in [ContractDataEntry](https://github.com/stellar/stellar-xdr/blob/4f524bbac80c781c06e4fb5fc93a2d0d331d6705/Stellar-ledger-entries.x#L490-L497). The [instance executable](https://github.com/stellar/stellar-xdr/blob/4f524bbac80c781c06e4fb5fc93a2d0d331d6705/Stellar-contract.x#L222-L245) identifies a built-in asset or supplies a direct 32-byte Wasm hash. An unsupported type, including an external reference, leaves `code.kind` and `code.status` at `unknown`.
3. For `code.kind = wasm`, `code.hash` is the lowercase hex hash from that instance. The inspector constructs [LedgerKey.contractCode](https://github.com/stellar/stellar-xdr/blob/4f524bbac80c781c06e4fb5fc93a2d0d331d6705/Stellar-ledger-entries.x#L635-L639) with the original hash bytes, as in [Stellar's JavaScript SDK](https://github.com/stellar/js-stellar-sdk/blob/c5707a80284619de8553501dd5f9b4407fecbb8b/src/rpc/server.ts#L894-L976). It checks the returned key and [code entry header](https://github.com/stellar/stellar-xdr/blob/4f524bbac80c781c06e4fb5fc93a2d0d331d6705/Stellar-ledger-entries.x#L513-L528), including the embedded hash. The RPC includes the bytecode. OrbitProof neither runs it nor includes it in the report. This check does not independently authenticate the node or the bytecode.

The HTTP body limits are 4 KiB for health, 96 KiB for the instance and 176 KiB for code. The latter two allow for Base64 and JSON around Testnet's 64 KiB contract data and 128 KiB Wasm limits observed on 2026-12-28. Each request has a 12-second timeout.

### Read the two lifetimes

Compare `instance` and `code.entry` using their **own** ledger tips. The reads can span several ledgers. Recheck after a deployment change or TTL extension.

- For a positive `liveUntilLedgerSeq`, the last live ledger is inclusive. Subtract the same response's `latestLedger` to count future live ledgers, with a floor of zero. A positive difference means `live`. Equality means `last-ledger` because that ledger has already closed. A smaller positive last live ledger means `expired`.
- A literal **`liveUntilLedgerSeq: 0`** is the archival marker. [Stellar Core](https://github.com/stellar/stellar-core/blob/8815ef1a508f28225e05ad1f494328bf05d66488/docs/software/commands.md#L756-L758) specifies the marker, [Stellar RPC](https://github.com/stellar/stellar-rpc/blob/e50c59040926477f27d0438107c1f02ced53dc02/cmd/stellar-rpc/internal/methods/get_ledger_entries.go#L208) passes the field through and [Stellar's lifetime guide](https://developers.stellar.org/docs/build/guides/archival/keep-data-alive) explains how to interpret it. The entry keeps that zero with status `archived`, a null remaining count and no expiry estimate. The original expiry time is unknown.
- An empty entries array means `not-found`. A matching entry with no lifetime means `no-ttl`. A failed read or unexpected key means `unavailable`. None of these establishes archival or proves that a contract never existed.

### How the time range is calculated

[getHealth](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getHealth) supplies two ledger numbers and their close times. `timing.secondsPerLedger` is elapsed seconds divided by **latest minus oldest**. The window spans one fewer interval than the number of ledger closes. The retention window itself says nothing about instance expiry.

For each entry, anchor the projection to the health response's own close time and project the first ledger **after** the last live one.

```text
steps = entry.liveUntilLedgerSeq + 1 - timing.latestLedger
estimated close = timing.latestClose + steps × seconds per ledger
```

`estimate.expectedISO` uses the observed mean. `earliestISO` and `latestISO` use 90% and 110% of that interval. These are illustrative speed changes. The range has no statistical confidence level and the actual close may fall outside it. A change to the TTL also changes the answer.

OrbitProof withholds the projection if the timing read is unhealthy, the latest close differs from the local clock by over a minute, the two ledger tips differ by more than a minute at the measured pace, or the projected window has already passed. Current ledger evidence remains available separately.

### Three public readings

From 05:04:36 to 05:04:38 UTC on 2026-12-28, Testnet reported ledger **6,482,123** for all three examples. The target was the submission deadline, `2026-12-29T20:00:00Z`. The health window ran from ledger 6,361,164 to 6,482,123 over 604,800 seconds, about 5.00004 seconds per interval. Rerun the check to see current values.

| Stellar example | Contract ID | Instance and code | Review status / first |
| --- | --- | --- | --- |
| [Native XLM](https://developers.stellar.org/docs/learn/fundamentals/stellar-data-structures/assets) | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | Live through 9,588,469. Built-in asset. | `likely-live` / `instance` |
| [Hello World deployment](https://developers.stellar.org/docs/build/guides/conventions/verify-deployed-contract) | `CAWCW3S6D3RRP43ED2QE64RZDKRJRXFZLWCGJXGIGWZA53MIYOT6CGNT` | Instance and Wasm both archived, each reporting zero. | `expired` / `both` |
| [CLI manual](https://developers.stellar.org/docs/tools/cli/stellar-cli) | `CCR6QKTWZQYW6YUJ7UP7XXZRLWQPFRV6SWBLQS4ZQOSAF4BOUD77OTE2` | No instance returned. No code key available. | `unknown` / `unknown` |

The Hello World instance supplied hash `19c96f6eada17234b37988ff7e1f5a31256462dafed1498422b7cb9e37bf4802`. Its Base64 `code.entry.key` was `AAAABxnJb26toXI0s3mI/34fWjElZGLa/tFJhCK3y543v0gC`. The official JavaScript SDK 17.5.0 independently decoded the same hash and produced the same key.
