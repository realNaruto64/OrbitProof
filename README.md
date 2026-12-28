# OrbitProof

Can a reviewer still check a Git commit on Stellar Testnet after the transaction falls out of RPC history? OrbitProof checks the original write, today's account data and the RPC node's current ledger range separately. All three can tell different stories.

## Recheck without an account

Use a current Node.js 22+ installation. Run these commands from the repository root. There are no packages to install.

```sh
node check.mjs
```

For the same check in a browser, run the local static server and open [OrbitProof on localhost](http://127.0.0.1:4173/).

```sh
node serve.mjs
```

**Recheck** reads the receipt and network again. **Save observation** downloads the readings with UTC timestamps and source URLs. This file is an unsigned observation. Keep the original receipt and the source revision for a later rerun. Stop the local server with Ctrl+C.

The page uses native modules over HTTP. A static host needs only `index.html`, `style.css`, `app.mjs`, `verify.mjs`, `README.md` and the issued `proof.json` together in one directory. The local server exposes only these files on loopback. Neither verifier needs a wallet, a token, a login or a signing key.

### What am I looking at?

- With **no receipt**, OrbitProof awaits its Testnet write. The page and CLI inspect one [unrelated public transaction](https://horizon-testnet.stellar.org/transactions/6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416) so you can see how the readings differ. It cannot qualify as OrbitProof evidence. A static host must return HTTP 404 or 204 for a missing receipt. An invalid file stops the check.
- With an **issued receipt**, both entry points automatically check that exact record. The highlighted dot marks the transaction's ledger. A dashed gap places an out-of-range dot off scale. The text gives the exact ledger distance. If Horizon cannot confirm the transaction, a claimed ledger is explicitly labelled.
- The saved report separates `horizonResult`, `state.current`, `window.position` and `rpcTx.status`. The RPC and Horizon requests are separate reads. Their latest ledgers may differ.

### Live observation from development

At **2026-12-28 04:19:37 UTC**, [Horizon](https://horizon-testnet.stellar.org/transactions/6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416/operations?limit=2) returned one successful third-party `manage_data` write at ledger **6,360,597**, closed on **2026-12-21 04:17:21 UTC**. The [account](https://horizon-testnet.stellar.org/accounts/GCIBCBN4OG75FM6JCD4UEMDOH4JVBZGY6S332ZIAHSQMBZFBZCNQK2YO) held a different value for that key. The official Testnet RPC reported ledgers **6,360,624 through 6,481,583** via `getHealth`, and `getTransaction` returned `NOT_FOUND`. The transaction was already 27 ledgers older than that window. The live check always queries the network again.

## Read the evidence

1. **Horizon history.** Fetch the transaction by its full hash and its operations with a limit of two. A match requires a successful transaction at the claimed ledger, operation count one and one successful [manage_data operation](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/operations/object/manage-data) bound to the same hash. Check the operation's effective source account, key and exact Base64 encoding of the 40 ASCII characters. A fee payer can differ from the operation source.
2. **Current state.** Independently read the account's data map. Compare the named entry with the receipt, even if Horizon history is unavailable. A missing key, a different value and an unreadable account have separate outcomes. The third-party comparison uses the actual operation's account, key and bytes.
3. **RPC history.** Compare the ledger with the inclusive bounds from [getHealth](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getHealth). The displayed size is latest minus oldest plus one. The configured maximum is reported separately. [getTransaction](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction) queries the hash independently. A missing result outside the window is compatible with an earlier success. A missing result inside it warrants another check. The bounds do not predict an expiry date.
4. **Source identity.** The Node CLI checks for the exact commit object and ancestry of the local checkout, without contacting Git remotes. A shallow checkout can omit an older commit. To check publication independently, open the repository in the receipt and compare its full public commit ID with `value`. The receipt itself can be added in a later commit. The on-chain bytes cannot prove repository ownership, authorship, publication or that the running page was built from that commit.

The verifier only makes application requests to [the official Testnet endpoints](https://developers.stellar.org/docs/networks), plus the page's own static files. Horizon uses HTTPS GET. The only RPC POST methods are `getHealth` and `getTransaction` on `https://soroban-testnet.stellar.org`. Responses are trusted API observations. A Testnet reset can remove both history and account state.

## Receipt contract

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

### CLI exit codes

| Code | Meaning |
| --- | --- |
| 0 | Historical write and current value match. RPC is healthy and confirms success or reports a missing entry older than both RPC responses’ lower bounds. Public Git availability is outside this result. |
| 1 | Invalid receipt, failed transaction or conflicting evidence, including a changed or missing key. Read the separate history and state results. |
| 2 | No receipt. Only the unrelated public observation was attempted. |
| 3 | Incomplete evidence, such as an unavailable source or an unexplained RPC miss. |

See [the shared verifier](verify.mjs) and [the CLI](check.mjs) for the comparisons and raw field names.
