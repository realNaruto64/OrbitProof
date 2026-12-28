# OrbitProof

**[Open OrbitProof on Stellar Testnet](https://realnaruto64.github.io/OrbitProof/)** · [Try Hello World](https://realnaruto64.github.io/OrbitProof/#contract=CAWCW3S6D3RRP43ED2QE64RZDKRJRXFZLWCGJXGIGWZA53MIYOT6CGNT) · [Check the OrbitProof receipt](https://realnaruto64.github.io/OrbitProof/#receipt) · [Inspect a third-party transaction](https://realnaruto64.github.io/OrbitProof/#tx=6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416)

Will your contract need restoration before a reviewer opens it? Set the end of the review period as your target. OrbitProof checks the contract instance and, for Wasm contracts, the code it references. It shows which lifetime runs out first and whether you may need to extend it.

## Try the Testnet XLM contract

The page opens with a fresh lookup of [Stellar’s native XLM contract](https://developers.stellar.org/docs/learn/fundamentals/stellar-data-structures/assets#in-a-contract). With no target in the link, OrbitProof suggests **one week from opening** using your device clock in UTC. Both checks are read-only. You need no wallet, Stellar account, signing key or installation.

The **yellow dot** marks your target. The **striped band** shows the estimated expiry of the entry to review first. A dot before the band means the entry is likely to stay live through your target. If the dot falls inside or beyond it, review extension options now. Without a usable estimate, read the current entry status below the result.

- **Testnet XLM** uses built-in asset code with no separate expiry. Only the instance needs a lifetime check.
- **Wasm contracts** have separate instance and code entries. Compare their last live ledgers even if the estimated dates look identical. If the RPC reports both entries archived, check restoration for both. The archival markers do not reveal which expired first.
- **Unconfirmed** means there is too little evidence. A missing instance leaves the code unidentified. An empty response alone does not establish archival.

To run the same page locally, use Node.js 22 or later with an internet connection and run this command from the repository root.

```sh
node serve.mjs
```

Open [OrbitProof locally](http://127.0.0.1:4173/). Stop the server with Ctrl+C when you finish.

### Check another contract or review time

1. In **Contract lifetime**, choose **Hello World** or **CLI guide** to check a [deployment example](https://developers.stellar.org/docs/build/guides/conventions/verify-deployed-contract) or [CLI example](https://developers.stellar.org/docs/tools/cli/stellar-cli) from Stellar. Examples run immediately. **Recheck** repeats the current lookup.
2. To check your own public Testnet contract, paste its ID. To change the review time, edit **Needed through (UTC)**. Choose **Check contract** after either edit.
3. Read the band for the estimated close of the first ledger after the last live one. It uses ledger intervals 10% shorter and 10% longer than the observed average. Actual timing can fall outside the band. If the RPC reports archival, look into restoration.

**Current state only** means the target passed before the reads finished. The page keeps the original UTC time and shows the latest instance and code readings. They cannot establish availability at a past time. Choose **Check next 7 days** for a fresh forecast of the same contract, or edit the time yourself.

Recheck near your target. Other storage and dependencies can expire separately, and OrbitProof does not test execution. [See the calculation, limitations and contract CLI exit codes](CONTRACT.md).

For a terminal forecast, use a future ISO timestamp with a UTC suffix or offset. This command calculates a target seven days ahead each time you run it in PowerShell or a POSIX shell. **Run the same check** on the page gives you the command for the exact displayed target.

```sh
node contract-check.mjs --review CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC "$(node -p 'new Date(Date.now() + 7 * 86400000).toISOString()')"
```

With **`--review`**, the CLI exit code follows the page’s `reviewStatus`. For future targets a known expiry or risk takes priority over missing evidence. Both the instance and any required Wasm code must look likely to stay live for exit code 0. A past target gives `target-passed` and exit code 1 in both CLI modes. Read `instance.status` and, when present, `code.entry.status` for current state.

The original two-argument command, `node contract-check.mjs CONTRACT_ID TARGET_ISO`, keeps the **instance-only** exit code. Both forms return the same fields. Compare `status`, `advice` and `estimate` for the instance with `code.status`, `code.advice` and `code.estimate`. Built-in assets report `code.status` as `not-required`.

`reviewFirst` identifies the entry to check first (`instance`, `code`, `both` or `unknown`). Compare `instance.liveUntilLedgerSeq` with `code.entry.liveUntilLedgerSeq` when both entries are available. A positive value is the last live ledger, inclusive. Zero is an archival marker.

### Check a transaction

Transaction history is separate from contract lifetime. A transaction can leave an RPC node’s history while the contract stays live. Opening **Transaction history** for the first time checks the [third-party example](https://horizon-testnet.stellar.org/transactions/6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416). Choose **Recheck** to repeat it, or paste any public Testnet transaction hash and choose **Check transaction**.

```sh
node check.mjs --tx 6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416
```

The yellow dot now marks the transaction ledger against the RPC node’s retained history. A dashed gap places an out-of-range dot off scale. Read the exact ledger distance below the ruler. A missing RPC result can coexist with success in Horizon. Account data is compared only for a single successful `manage_data` write. A later write or removal can change the current value while the original transaction remains successful. [Read the transaction method and CLI exit codes](TRANSACTION.md).

### Hand off a check

- **Recheck** reads the network again. **Save JSON** downloads the unsigned observation with UTC timestamps and source URLs. Keep it with the source revision and any original receipt. Each endpoint has its own observation time.
- **Copy check link** includes the contract ID and fixed UTC target, the transaction hash, or a request for this site’s current OrbitProof receipt. The recipient gets a fresh lookup. To suggest a new week on every opening, [share XLM without a target](https://realnaruto64.github.io/OrbitProof/#contract=CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC). A loopback link requires the recipient to run a local server too.
- Links labelled **docs** describe the RPC methods. **Observation details** and **Save JSON** contain the actual readings. The transaction, operations and account links open Horizon records.
- The URL fragment (`#contract=…&target=…Z`, `#tx=…` or `#receipt`) stays out of HTTP requests to the static host. Anyone with the link can read its inputs. Stellar receives the public instance key and, for Wasm, the code key, or the transaction lookup. The target time stays in the browser.

### Static hosting

Serve `index.html`, `style.css`, `app.mjs`, `contract.mjs`, `verify.mjs`, `proof.json`, `CONTRACT.md`, `TRANSACTION.md` and `README.md` together. Serve modules with a JavaScript MIME type. On a host without a receipt, requests for `proof.json` should return 404 or 204. The loopback server limits access to these files.

## OrbitProof receipt for revision d704e0a

At **2026-12-28 05:23:36 UTC**, [a Testnet transaction](https://horizon-testnet.stellar.org/transactions/9f9b55a32db8ae388bd3dc495e1863cd1fb22022451889de9df532621e7596e0) recorded [commit d704e0a](https://github.com/realNaruto64/OrbitProof/commit/d704e0a7efba01679358695fe2f41dfa49cd33ac) under `orbitproof.v1` in ledger **6,482,351**. The [receipt](proof.json) identifies that source revision. Later commits include the receipt itself and updates to the verifier. The write cannot establish which revision is deployed or whether a contract will stay live.

[Check the receipt](https://realnaruto64.github.io/OrbitProof/#receipt) or choose **OrbitProof receipt** in **Transaction history**. The button appears when the site provides a readable receipt with the required fields. Compare the write with **Receipt JSON** and the linked **GitHub commit**. The verifier only reads public records. It never runs the [issuer](tools/issue/README.md). To include a local Git check, run the following command.

```sh
node check.mjs
```

Without a receipt, both public checks remain available and the CLI with no arguments returns the unrelated public observation and exit code 2. An invalid receipt stops the receipt check. A public hash lookup alone never verifies OrbitProof.

With a receipt, check `horizonResult`, `state.current`, `window.position` and `rpcTx.status` separately. A ledger taken from an unconfirmed receipt is labelled as claimed.

[Check the signed OrbitProof transaction offline with `node check-offline.mjs`](TRANSACTION.md#check-the-orbitproof-signature-offline) even after a Testnet reset.

### Third-party transaction observed during development

At **2026-12-28 04:19:37 UTC**, [Horizon](https://horizon-testnet.stellar.org/transactions/6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416/operations?limit=2) returned one successful third-party `manage_data` write at ledger **6,360,597**, closed on **2026-12-21 04:17:21 UTC**. The [account](https://horizon-testnet.stellar.org/accounts/GCIBCBN4OG75FM6JCD4UEMDOH4JVBZGY6S332ZIAHSQMBZFBZCNQK2YO) held a different value for that key. The official Testnet RPC reported ledgers **6,360,624 through 6,481,583** via `getHealth`, and `getTransaction` returned `NOT_FOUND`. The transaction was already 27 ledgers older than that window. The live check always queries the network again.

### How the receipt is checked

1. **Horizon history.** Fetch the transaction by its full hash and its operations with a limit of two. A match requires a successful transaction at the claimed ledger, operation count one and one successful [manage_data operation](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/operations/object/manage-data) bound to the same hash. Check the operation's effective source account, key and exact Base64 encoding of the 40 ASCII characters. A fee payer can differ from the operation source.
2. **Current state.** Independently read the account's data map. Compare the named entry with the receipt, even if Horizon history is unavailable. A missing key, a different value and an unreadable account have separate outcomes. The third-party comparison uses the actual operation's account, key and bytes.
3. **RPC history.** Compare the ledger with the inclusive bounds from [getHealth](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getHealth). The displayed size is latest minus oldest plus one. The configured maximum is reported separately. [getTransaction](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction) queries the hash independently. A missing result outside the window is compatible with an earlier success. A missing result inside it warrants another check. The bounds do not predict an expiry date.
4. **Source identity.** The Node CLI checks for the exact commit object and ancestry of the local checkout, without contacting Git remotes. A shallow checkout can omit an older commit. To check publication independently, open the repository in the receipt and compare its full public commit ID with `value`. The receipt itself can be added in a later commit. The on-chain bytes cannot prove repository ownership, authorship, publication or that the running page was built from that commit.

The verifier only makes application requests to [the official Testnet endpoints](https://developers.stellar.org/docs/networks), plus the page's own static files. Horizon uses HTTPS GET. The only RPC POST methods are `getHealth`, `getTransaction` and `getLedgerEntries` on `https://soroban-testnet.stellar.org`. Responses are trusted API observations. A Testnet reset can remove history, account state and contracts.

### Required receipt fields

The project's [proof.json](proof.json) contains exactly these seven fields.

| Field | Required content |
| --- | --- |
| `network` | `testnet` |
| `account` | The operation's Stellar G-address |
| `key` | `orbitproof.v1` |
| `value` | The exact 40 hexadecimal characters of the chosen Git commit as a string |
| `txHash` | Full 64-character hexadecimal transaction hash |
| `ledger` | Positive ledger sequence as a JSON number |
| `repository` | `https://github.com/realNaruto64/OrbitProof` |

The verifier accepts no alternate endpoint. It checks the address shape locally and compares the account against Horizon. Never place private material in the receipt.

### Receipt CLI exit codes (no arguments)

| Code | Meaning |
| --- | --- |
| 0 | Historical write and current value match. RPC is healthy and confirms success or reports a missing entry older than both RPC responses’ lower bounds. Public Git availability is outside this result. |
| 1 | Invalid receipt, failed transaction or conflicting evidence, including a changed or missing key. Read the separate history and state results. |
| 2 | No receipt. Only the unrelated public observation was attempted. |
| 3 | Incomplete evidence, such as an unavailable source or an unexplained RPC miss. |

See [the shared verifier](verify.mjs) and [the CLI](check.mjs) for the comparisons and raw field names.

## License

OrbitProof’s original code and documentation are available under the [MIT License](LICENSE). The optional issuer’s [third-party dependencies](tools/issue/package-lock.json), including `@stellar/stellar-sdk` (Apache-2.0), retain their own licenses.
