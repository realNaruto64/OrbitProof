import { Networks, StrKey, TransactionBuilder } from '@stellar/stellar-sdk/base';

export const HORIZON = 'https://horizon-testnet.stellar.org';
export const FRIENDBOT = 'https://friendbot.stellar.org';
export const KEY = 'orbitproof.v1';
const repo = 'realNaruto64/OrbitProof';
const github = 'https://api.github.com/repos/' + repo;
export const REPOSITORY = 'https://github.com/' + repo;
export const commitId = s => typeof s === 'string' && /^[0-9a-f]{40}$/.test(s);
export const hashId = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
export const publicId = s => typeof s === 'string' && StrKey.isValidEd25519PublicKey(s);
const ledgerId = n => Number.isSafeInteger(n) && n > 0 && n <= 0xffffffff;

// Only fixed messages and validated public identifiers may reach the console.
export class Stop extends Error {}
export function requireThat(ok, message) {
  if (!ok) throw new Stop(message);
}

async function get(url, label, allowMissing = false) {
  try {
    const response = await fetch(url, {
      credentials: 'omit', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'OrbitProof-issue' }
    });
    if (allowMissing && response.status === 404) return null;
    requireThat(response.ok, label + ' returned HTTP ' + response.status + '.');
    return await response.json();
  } catch (e) {
    if (e instanceof Stop) throw e;
    throw new Stop(label + ' unavailable or invalid. Retry the read later.');
  }
}

export async function testnet() {
  const root = await get(HORIZON + '/', 'Horizon');
  requireThat(root.network_passphrase === Networks.TESTNET &&
    root._links?.friendbot?.href === FRIENDBOT + '/{?addr}' &&
    ledgerId(root.history_latest_ledger), 'Unrecognized Testnet service.');
  return { network: 'testnet', latestLedger: root.history_latest_ledger,
    closedAt: root.history_latest_ledger_closed_at };
}

export async function accountAt(account) {
  requireThat(publicId(account), 'Invalid public account.');
  const a = await get(HORIZON + '/accounts/' + account, 'Account lookup', true);
  if (a === null) return null;
  requireThat(a.account_id === account && a.data && typeof a.data === 'object' &&
    typeof a.sequence === 'string' && /^\d+$/.test(a.sequence), 'Invalid Horizon account.');
  return a;
}

export function receipt(p) {
  requireThat(p?.network === 'testnet' && p.repository === REPOSITORY && p.key === KEY &&
    commitId(p.value) && publicId(p.account) && hashId(p.txHash) && ledgerId(p.ledger) &&
    Object.keys(p).length === 7, 'Invalid existing proof. Keep all records and investigate.');
  return p;
}

// Resolve the exact public default-branch head first. A fork-only commit can
// appear in GitHub's commit API without belonging to this repository's history.
export async function publication(value) {
  const meta = await get(github, 'Public repository');
  requireThat(meta.private === false && meta.html_url === REPOSITORY &&
    typeof meta.default_branch === 'string', 'Unexpected or nonpublic repository.');
  const head = await get(github + '/commits/' + encodeURIComponent(meta.default_branch), 'Public head');
  requireThat(commitId(head.sha), 'No public head.');
  const previous = await get(github + '/commits?sha=' + head.sha + '&path=proof.json&per_page=1',
    'Receipt history');
  requireThat(Array.isArray(previous), 'Cannot check existing proofs.');
  let proof;
  if (previous.length) {
    // A previous deletion must also block issuance. Read only the current file.
    const file = await get(github + '/contents/proof.json?ref=' + head.sha, 'Prior proof in history');
    requireThat(file.type === 'file' && file.encoding === 'base64', 'Cannot read prior proof.');
    proof = receipt(JSON.parse(Buffer.from(file.content, 'base64').toString('utf8')));
  }
  const target = proof?.value ?? value;
  if (target && target !== head.sha) {
    requireThat(commitId(target), 'Invalid commit ID.');
    const diff = await get(github + '/compare/' + target + '...' + head.sha + '?per_page=1',
      'Public commit ancestry');
    requireThat(diff.base_commit?.sha === target && diff.merge_base_commit?.sha === target &&
      diff.status === 'ahead', 'Commit is outside the public default branch.');
  }
  return { head: head.sha, proof };
}

export function digest(tx) {
  return Buffer.from(tx.hash()).toString('hex');
}

// Audit a public ManageData operation without assuming the transaction and
// operation sources are the same. Neither the value nor the XDR is printed.
export async function inspect(txHash) {
  requireThat(hashId(txHash), 'Invalid transaction hash.');
  const url = HORIZON + '/transactions/' + txHash;
  const t = await get(url, 'Transaction lookup', true);
  requireThat(t !== null, 'Transaction not visible. A missing record never permits a retry of send.');
  requireThat(t.hash === txHash && t.successful === true && ledgerId(t.ledger) &&
    t.operation_count === 1, 'Expected a successful single-operation transaction.');
  const tx = TransactionBuilder.fromXdr(t.envelope_xdr, Networks.TESTNET);
  const op = tx.operations[0];
  requireThat(digest(tx) === txHash && tx.source === t.source_account &&
    tx.operations.length === 1 && op.type === 'manageData' && op.value instanceof Uint8Array,
    'Testnet envelope does not contain one data write.');
  const account = op.source ?? tx.source;
  const encoded = Buffer.from(op.value).toString('base64');
  const records = (await get(url + '/operations?limit=2', 'Operation lookup'))._embedded.records;
  const row = records[0];
  requireThat(records.length === 1 && row.transaction_successful === true &&
    row.transaction_hash === txHash && row.type === 'manage_data' &&
    row.source_account === account && row.name === op.name && row.value === encoded,
    'Horizon operation and envelope disagree.');
  const a = await accountAt(account);
  return { txHash, ledger: t.ledger, account, sameSource: tx.source === account,
    key: op.name, encoded, current: a?.data[op.name] === encoded };
}

export async function confirm({ account, value, txHash, ledger }) {
  const t = await inspect(txHash);
  requireThat(t.sameSource && t.account === account && t.key === KEY && t.current &&
    t.encoded === Buffer.from(value, 'ascii').toString('base64') &&
    (ledger === undefined || t.ledger === ledger), 'Existing record does not match. No proof exported.');
  return receipt({ network: 'testnet', account, key: KEY, value, txHash,
    ledger: t.ledger, repository: REPOSITORY });
}
