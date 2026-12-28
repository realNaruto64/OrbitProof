# OrbitProof

**[Open OrbitProof on Stellar Testnet](https://realnaruto64.github.io/OrbitProof/)** · [Try Hello World](https://realnaruto64.github.io/OrbitProof/#contract=CAWCW3S6D3RRP43ED2QE64RZDKRJRXFZLWCGJXGIGWZA53MIYOT6CGNT) · [Check a public transaction](https://realnaruto64.github.io/OrbitProof/#tx=6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416)

Will your contract need restoration before a reviewer opens it? Set the end of the review period as your target. OrbitProof checks the contract instance and, for Wasm contracts, the code it references. It shows which lifetime runs out first and whether you may need to extend it.

## Try the Testnet XLM contract

The page opens with a fresh lookup of [Stellar’s native XLM contract](https://developers.stellar.org/docs/learn/fundamentals/stellar-data-structures/assets#in-a-contract). Both checks are read-only. You need no wallet, Stellar account, signing key or installation.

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

1. In **Contract lifetime**, paste your own public Testnet contract ID or choose [Hello World](https://developers.stellar.org/docs/build/guides/conventions/verify-deployed-contract) or the [Stellar CLI guide](https://developers.stellar.org/docs/tools/cli/stellar-cli) example. Each example triggers a fresh lookup.
2. Set **Needed through (UTC)** to the last time you expect someone to access the contract. The initial suggestion is the submission deadline, **29 December 2026 at 20:00 UTC**. The review date may be later. After the deadline the page suggests a week from opening.
3. Choose **Check contract**. The band shows when the first ledger after the last live one could close, using ledger intervals 10% shorter and 10% longer than the observed average. Actual timing can fall outside the band. If the RPC reports archival, look into restoration.

Recheck near your target. Other storage and dependencies can expire separately, and OrbitProof does not test execution. [See the calculation, limitations and contract CLI exit codes](CONTRACT.md).

For a terminal check, use a future ISO timestamp with a UTC suffix or offset. This command uses the submission deadline. Once it passes, use the command shown under **Run the same check** with your new target.

```sh
node contract-check.mjs --review CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC 2026-12-29T20:00:00Z
```

With **`--review`**, the CLI exit code follows the page’s `reviewStatus`. A known expiry or risk takes priority over missing evidence. Both the instance and any required Wasm code must look likely to stay live for exit code 0.

The original two-argument command, `node contract-check.mjs CONTRACT_ID TARGET_ISO`, keeps the **instance-only** exit code. Both forms return the same fields. Compare `status`, `advice` and `estimate` for the instance with `code.status`, `code.advice` and `code.estimate`. Built-in assets report `code.status` as `not-required`.

`reviewFirst` identifies the entry to check first (`instance`, `code`, `both` or `unknown`). Compare `instance.liveUntilLedgerSeq` with `code.entry.liveUntilLedgerSeq` when both entries are available. A positive value is the last live ledger, inclusive. Zero is an archival marker.

### Check a transaction

Transaction history is separate from contract lifetime. A transaction can leave an RPC node’s history while the contract stays live. Open **Transaction history**, paste any public Testnet transaction hash and choose **Check transaction**. Or inspect the [third-party example](https://horizon-testnet.stellar.org/transactions/6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416).

```sh
node check.mjs --tx 6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416
```

The yellow dot now marks the transaction ledger against the RPC node’s retained history. A dashed gap places an out-of-range dot off scale. Read the exact ledger distance below the ruler. A missing RPC result can coexist with success in Horizon. Account data is compared only for a single successful `manage_data` write. [Read the transaction method and CLI exit codes](TRANSACTION.md).

### Hand off a check

- **Recheck** reads the network again. **Save JSON** downloads the unsigned observation with UTC timestamps and source URLs. Keep it with the source revision and any original receipt. Each endpoint has its own observation time.
- **Copy check link** includes the contract ID and UTC target, the transaction hash, or a request for this site’s current OrbitProof receipt. The recipient gets a fresh lookup. For example, [reopen the XLM deadline check locally](http://127.0.0.1:4173/#contract=CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC&target=2026-12-29T20:00:00Z). A past target must be changed before rechecking. A loopback link requires the recipient to run a local server too.
- The URL fragment (`#contract=…&target=…Z`, `#tx=…` or `#receipt`) stays out of HTTP requests to the static host. Anyone with the link can read its inputs. Stellar receives the public instance key and, for Wasm, the code key, or the transaction lookup. The target time stays in the browser.

### Static hosting

Serve `index.html`, `style.css`, `app.mjs`, `contract.mjs`, `verify.mjs`, `CONTRACT.md`, `TRANSACTION.md` and `README.md` together. Serve modules with a JavaScript MIME type. The optional `proof.json` must return 404 or 204 when absent. The loopback server limits access to these files.

## Optional OrbitProof receipt

No OrbitProof receipt has been issued on Testnet. Issuing one requires a separate transaction using the [issuer](tools/issue/README.md). Neither public check runs the issuer.

Choose **OrbitProof receipt** under **Transaction history**, or use the following command.

```sh
node check.mjs
```

A receipt ties a specific account write to a Git commit. Without a receipt, both public checks remain available. The CLI with no arguments returns the unrelated public observation and exit code 2. An invalid receipt stops the receipt check. A public hash lookup alone never verifies OrbitProof.

With a receipt, check `horizonResult`, `state.current`, `window.position` and `rpcTx.status` separately. A ledger taken from an unconfirmed receipt is labelled as claimed.

### Live observation from development

At **2026-12-28 04:19:37 UTC**, [Horizon](https://horizon-testnet.stellar.org/transactions/6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416/operations?limit=2) returned one successful third-party `manage_data` write at ledger **6,360,597**, closed on **2026-12-21 04:17:21 UTC**. The [account](https://horizon-testnet.stellar.org/accounts/GCIBCBN4OG75FM6JCD4UEMDOH4JVBZGY6S332ZIAHSQMBZFBZCNQK2YO) held a different value for that key. The official Testnet RPC reported ledgers **6,360,624 through 6,481,583** via `getHealth`, and `getTransaction` returned `NOT_FOUND`. The transaction was already 27 ledgers older than that window. The live check always queries the network again.

### How the receipt is checked

1. **Horizon history.** Fetch the transaction by its full hash and its operations with a limit of two. A match requires a successful transaction at the claimed ledger, operation count one and one successful [manage_data operation](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/operations/object/manage-data) bound to the same hash. Check the operation's effective source account, key and exact Base64 encoding of the 40 ASCII characters. A fee payer can differ from the operation source.
2. **Current state.** Independently read the account's data map. Compare the named entry with the receipt, even if Horizon history is unavailable. A missing key, a different value and an unreadable account have separate outcomes. The third-party comparison uses the actual operation's account, key and bytes.
3. **RPC history.** Compare the ledger with the inclusive bounds from [getHealth](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getHealth). The displayed size is latest minus oldest plus one. The configured maximum is reported separately. [getTransaction](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction) queries the hash independently. A missing result outside the window is compatible with an earlier success. A missing result inside it warrants another check. The bounds do not predict an expiry date.
4. **Source identity.** The Node CLI checks for the exact commit object and ancestry of the local checkout, without contacting Git remotes. A shallow checkout can omit an older commit. To check publication independently, open the repository in the receipt and compare its full public commit ID with `value`. The receipt itself can be added in a later commit. The on-chain bytes cannot prove repository ownership, authorship, publication or that the running page was built from that commit.

The verifier only makes application requests to [the official Testnet endpoints](https://developers.stellar.org/docs/networks), plus the page's own static files. Horizon uses HTTPS GET. The only RPC POST methods are `getHealth`, `getTransaction` and `getLedgerEntries` on `https://soroban-testnet.stellar.org`. Responses are trusted API observations. A Testnet reset can remove history, account state and contracts.

### Required receipt fields

Place the issuer's **real** `proof.json` at the project root after the transaction succeeds. Supply a JSON object with exactly these seven fields.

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
