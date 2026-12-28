# Inspect a Stellar Testnet transaction

Run either command from the repository root with Node.js 22 or later. The first looks up a contract call. The second looks up the public `manage_data` example.

```sh
node check.mjs --tx 311f9c89de1a0259fa49e2d9c8106d270d81c0457cff01463621eb5528b3aa10
node check.mjs --tx 6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416
```

Replace the hash with any public Testnet transaction ID. In JavaScript, call `await inspectTransaction(hash)` from the [shared verifier](verify.mjs). It trims whitespace, requires 64 hexadecimal characters and lowercases the ID before any requests. It uses only the fixed Stellar Testnet endpoints. The command skips the local receipt and Git checks. The resulting `third-party` observation cannot verify an OrbitProof receipt.

## Read the report

1. **Transaction outcome.** Compare the requested `hash` with `tx.hash` from [Horizon](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/transactions/object). For a matching record, `horizonResult` is `public` on success and `failed` on failure. A different hash gives `mismatch`. Missing evidence gives `unknown`. The transaction's `createdAt` is its ledger time. Each `observed` records when the client finished that read. The final `checkedAt` covers the report as a whole.
2. **History window.** The [getHealth](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getHealth) range is inclusive. `window.position` places the transaction before, inside or after that range when the ledger is known. `window.ledgerSource` identifies the basis for the comparison. The boundary moves with new ledgers and gives no exact future expiry time.
3. **Independent lookup.** [getTransaction](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction) supplies `rpcTx.txHash`, its own bounds and a status. Check `ledgerMatches` and `statusMatches` when available. Two sources can agree that a transaction failed. A `NOT_FOUND` result alone cannot establish failure. An older transaction may have left the node's history, even when Horizon still reports it.
4. **Account data.** For a successful single [manage_data](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/operations/object/manage-data) write, compare the original Base64 `op.value` with `state.value` for the same account and key. The current result is `same`, `different` or `missing`. An unreadable account gives `state.error`. Other operations, deletions, multiple operations and failed transactions have `state.applicable: false` with a reason. Only reads actually attempted have observation times.

## CLI result

With `--tx`, exit **0** means Horizon recorded success and a healthy RPC either confirms it or returns a miss older than both RPC lower bounds. A later key change or removal leaves that historical success intact. Exit **1** indicates invalid input, a failed transaction or a conflicting hash or ledger. Exit **3** indicates incomplete evidence, including an unexplained RPC miss or an unavailable data comparison.

Running `node check.mjs` without arguments keeps the [receipt workflow](README.md). Without a receipt, it returns **2** and includes the public example. The examples above depend on live records that may disappear after a Testnet reset.

## Check the OrbitProof signature offline

If the transaction has left RPC history or Testnet has reset, run this from the source directory with Node.js 22 or later. It needs no network connection, login, wallet, Git history or package installation.

```sh
node check-offline.mjs
```

The [offline checker](check-offline.mjs) contains one public signed transaction envelope. On December 28, 2026, its bytes matched Horizon, Testnet RPC and the Stellar history archive at checkpoint 6,482,367.

Exit **0** means the Testnet transaction hash matches [proof.json](proof.json), the account’s Ed25519 signature is valid and the signed fields match the receipt. A failed or incomplete check exits **1**.

Look for `"signature": "valid"` and `"signedFieldsMatch": true`. The single `manage_data` operation asks Stellar to set `orbitproof.v1` to `d704e0a7efba01679358695fe2f41dfa49cd33ac`.

The signature covers the instruction to write. The ledger number in the receipt is a separate claim. This check cannot prove ledger inclusion, transaction success, signing or execution time, authorship, copyright ownership or deployment.
