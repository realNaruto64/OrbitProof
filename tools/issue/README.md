# Record one OrbitProof commit on Stellar Testnet

Use one operator and one checkout for the entire run. Keep this directory on a
local filesystem that supports hard links. Only `send` can create a Testnet
account or submit a transaction. It requires separate approval for the exact
commit, including the Friendbot request. No wallet, token, seed or real XLM is
needed. Never pass credentials to this tool.

## Read-only checks

From the repository root, use Node.js 22.12+ and npm. Dependencies are local to
this directory. These commands do not fund, sign or submit anything.

```powershell
Set-Location tools/issue
npm ci --ignore-scripts --no-audit --no-fund
node --check read.mjs
node --check issue.mjs
node issue.mjs health
```

To examine a public, unrelated ManageData write, use the same transaction as
the project verifier while it remains in Testnet history.

```powershell
node issue.mjs health 6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416
```

`sameSource` compares the transaction and operation accounts. `current` checks
whether the operation's value is still on that account. Neither flag is
required for an unrelated write. This command never exports a proof.

## Prepare the public commit

Publish the intended revision to the default branch of
[realNaruto64/OrbitProof](https://github.com/realNaruto64/OrbitProof) first.
Use the following commands only if the current local HEAD is that revision.
Review the full lowercase 40-character ID. Keep it unchanged across steps.

```powershell
$commit = git rev-parse --verify HEAD
node issue.mjs status $commit
```

`status` only reads. It checks Testnet, local records and public GitHub history.
The commit must equal or be an ancestor of the public default-branch head.
A prior root `proof.json` in that history blocks a new run even if it was later
removed. Stop if there is any earlier attempt, including in another checkout.
For an existing run, use the recovery instructions below.

After a successful check with `no-local-run`, reserve the ID locally.

```powershell
node issue.mjs create $commit
```

`create` writes only an immutable intent in `.runs/`. It generates no key and
performs no external changes. Check that `stage` is `created` and `value` is the
reviewed ID. This step does not authorize sending.

## Send once, only after explicit approval

Run the following command once for the approved ID. The flag asserts that
approval has already been granted. Do not automate this step or wrap it in a retry.

```powershell
node issue.mjs send $commit --approve-testnet
```

The process rechecks publication and Testnet, generates a fresh key in memory,
reserves its public account locally, and requests test XLM from the official
Friendbot once. It builds one ManageData operation with the key `orbitproof.v1`
and the 40 ASCII commit characters. It uses the SDK base fee and a 120-second
time bound. It records the transaction hash before signing and making one
Horizon submission. The key and signed envelope are never written or printed.
The tool accepts no network override, destination or payment instruction.

A submission response is insufficient for export. The tool reads back the
successful ledger transaction, recomputes the Testnet hash from its envelope,
checks the single operation and both sources, and verifies the current account
data. Only then does it expose `tools/issue/proof.json` with the seven fields
`network`, `account`, `key`, `value`, `txHash`, `ledger` and `repository`.

## Recovery and handoff

```powershell
node issue.mjs status
node issue.mjs resume
```

- `status` never writes. `resume` repeats the reads and can restore a verified
  local output. Neither command calls Friendbot, generates keys, signs or submits.
- An intent alone means the account step has not been reserved. Check the ID
  and approval before the first send.
- If only an account was reserved, let the original process finish. After a
  process exit its key is gone. Preserve the run for review. There is no
  automatic replacement account or reset.
- After a timeout, lost response or interruption with a hash, wait for Horizon
  ingestion and use `resume` again. Missing, failed, conflicting or unavailable
  data never authorizes a new send. Nonzero exit means stop and inspect.
- Preserve `.runs/` and the local output, including after a Testnet reset.
  Both are ignored by Git. Treat them as read-only. Local exclusive files
  cannot coordinate separate clones before a receipt is public.

After `confirmed`, the parent can copy the verified output to the repository
root without overwriting an existing file and run the independent verifier.

```powershell
[System.IO.File]::Copy((Resolve-Path ./proof.json).Path, (Join-Path (Resolve-Path ../..).Path 'proof.json'), $false)
node ../../check.mjs
```

The CLI never commits or publishes the receipt. Testnet can reset and history
can expire. Keep the original proof with the project.

## References

[Official SDK release](https://github.com/stellar/js-stellar-sdk/releases/tag/v17.5.0)
· [Testnet endpoints and resets](https://developers.stellar.org/docs/networks/index)
· [Manage Data](https://developers.stellar.org/docs/data/apis/horizon/api-reference/resources/operations/object/manage-data)
· [Horizon submission](https://developers.stellar.org/docs/data/apis/horizon/api-reference/submit-a-transaction)
· [GitHub commit comparison](https://docs.github.com/en/rest/commits/commits#compare-two-commits)
