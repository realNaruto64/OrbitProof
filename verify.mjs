// Shared by the static page and the CLI. No endpoint is read from the receipt.
export const HORIZON = 'https://horizon-testnet.stellar.org';
export const RPC = 'https://soroban-testnet.stellar.org';
export const REPOSITORY = 'https://github.com/realNaruto64/OrbitProof';
export const KEY = 'orbitproof.v1';

// This public transaction belongs to someone else. It can never verify OrbitProof.
const PUBLIC_HASH = '6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416';
const isHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
const isAccount = value => typeof value === 'string' && /^G[A-Z2-7]{55}$/.test(value);
const isLedger = n => Number.isSafeInteger(n) && n > 0 && n <= 0xffffffff;

export function parseProof(text) {
  const p = JSON.parse(text);
  if (p?.network !== 'testnet' || p.repository !== REPOSITORY || p.key !== KEY ||
      !isAccount(p.account) || !isLedger(p.ledger) || Object.keys(p).length !== 7 ||
      typeof p.value !== 'string' || !/^[a-f0-9]{40}$/i.test(p.value) ||
      !isHash(p.txHash)) {
    throw new Error('Invalid proof.json. See the seven required fields in README.md.');
  }
  return p;
}

async function read(url, options) {
  try {
    const res = await fetch(url, {
      ...options, cache: 'no-store', credentials: 'omit', redirect: 'error',
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) return { error: 'HTTP ' + res.status, observed: new Date().toISOString() };
    const data = await res.json();
    return { data, observed: new Date().toISOString() };
  } catch (err) {
    return { error: err.name === 'TimeoutError' ? 'Timeout' : 'Read failed', observed: new Date().toISOString() };
  }
}

async function rpc(method, params) {
  const { data, error, observed } = await read(RPC, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: method, method, params })
  });
  if (error) return { error, observed };
  if (data?.id !== method || data.jsonrpc !== '2.0' || data.error || !data.result) {
    return { error: 'RPC read failed', observed };
  }
  return { data: data.result, observed };
}

function time(seconds) {
  const ms = Number(seconds) * 1000;
  return ms > 0 && Number.isFinite(new Date(ms).getTime()) ? new Date(ms).toISOString() : null;
}

function history({ data, error, observed }, ledger, ledgerSource) {
  if (error) return { error, observed };
  const { status, oldestLedger, latestLedger, ledgerRetentionWindow } = data;
  if (!isLedger(oldestLedger) || !isLedger(latestLedger) || oldestLedger > latestLedger) {
    return { error: 'No usable RPC bounds', observed };
  }
  const position = !ledger ? 'unknown' : ledger < oldestLedger ? 'before'
    : ledger > latestLedger ? 'after' : 'inside';
  return {
    status, oldestLedger, latestLedger, ledgerRetentionWindow,
    retained: latestLedger - oldestLedger + 1,
    oldestClose: time(data.oldestLedgerCloseTime),
    latestClose: time(data.latestLedgerCloseTime),
    ledger: ledger ?? null, ledgerSource, position, observed
  };
}

function rpcTransaction({ data, error, observed }, hash, ledger, tx) {
  if (error) return { error, observed };
  const { status, txHash, oldestLedger, latestLedger } = data;
  const hashMatches = isHash(txHash) ? txHash === hash : null;
  if (!['NOT_FOUND', 'SUCCESS', 'FAILED'].includes(status) || !hashMatches) {
    return { error: 'Unexpected RPC transaction response', txHash, hashMatches, observed };
  }
  const lookup = {
    status, txHash, hashMatches, oldestLedger, latestLedger, observed,
    oldestClose: time(data.oldestLedgerCloseTime), latestClose: time(data.latestLedgerCloseTime)
  };
  if (status === 'NOT_FOUND') {
    const predatesLookup = isLedger(oldestLedger) && isLedger(latestLedger) &&
      oldestLedger <= latestLedger && isLedger(ledger) && ledger < oldestLedger;
    return { ...lookup, predatesLookup, statusMatches: null, ledgerMatches: null };
  }
  if (!isLedger(data.ledger)) return { error: 'Missing RPC transaction ledger', txHash, observed };
  return {
    ...lookup, ledger: data.ledger, ledgerMatches: ledger ? ledger === data.ledger : null,
    statusMatches: tx.hashMatches ? tx.successful === (status === 'SUCCESS') : null,
    createdAt: time(data.createdAt)
  };
}

function transaction({ data, error, observed }, hash, proof) {
  if (error) return { error, observed };
  if (!isHash(data?.hash) || typeof data.successful !== 'boolean' ||
      !isLedger(data.ledger) || !Number.isFinite(Date.parse(data.created_at)) ||
      !Number.isSafeInteger(data.operation_count) || data.operation_count < 0) {
    return { error: 'Incomplete Horizon transaction', observed };
  }
  return {
    hash: data.hash, hashMatches: data.hash === hash, successful: data.successful,
    ledger: data.ledger, createdAt: data.created_at, operationCount: data.operation_count,
    ledgerMatches: proof ? data.ledger === proof.ledger : null, observed
  };
}

function operation({ data, error, observed }, hash, proof) {
  if (error) return { error, observed };
  const rows = data?._embedded?.records;
  if (!Array.isArray(rows)) return { error: 'Missing operation list', observed };
  if (rows.length !== 1) return { single: false, observed };
  const [op] = rows;
  if (!isHash(op?.transaction_hash) || typeof op.transaction_successful !== 'boolean' ||
      typeof op.type !== 'string') return { error: 'Incomplete Horizon operation', observed };
  const manageData = op.type === 'manage_data';
  const matches = proof ? {
    accountMatches: op.source_account === proof.account,
    keyMatches: op.name === proof.key,
    // Match the 40 ASCII characters exactly, not the 20 raw bytes of a Git hash.
    valueMatches: op.value === btoa(proof.value)
  } : {};
  return {
    single: true, transactionHash: op.transaction_hash, hashMatches: op.transaction_hash === hash,
    successful: op.transaction_successful, type: op.type, sourceAccount: op.source_account,
    createdAt: op.created_at,
    ...(manageData ? { name: op.name, value: op.value } : {}),
    dataWrite: manageData && isAccount(op.source_account)
      && typeof op.name === 'string' && typeof op.value === 'string',
    ...matches, observed
  };
}

function accountData({ data, error, observed }, target) {
  if (error) return { error, observed };
  if (data?.account_id !== target.account || !data.data || typeof data.data !== 'object' ||
      Array.isArray(data.data)) {
    return { error: 'Incomplete Horizon account', observed };
  }
  const present = Object.hasOwn(data.data, target.key);
  const value = present ? data.data[target.key] : null;
  if (present && typeof value !== 'string') return { error: 'Invalid account data', observed };
  const current = !present ? 'missing' : value === target.encoded ? 'same' : 'different';
  return { account: data.account_id, key: target.key, value, current, observed };
}

function proofResult(tx, op) {
  if (!tx.error && (!tx.hashMatches || !tx.successful || tx.operationCount !== 1 ||
      !tx.ledgerMatches)) return 'mismatch';
  if (!op.error && (!op.single || !op.hashMatches || !op.successful || !op.dataWrite ||
      !op.accountMatches || !op.keyMatches || !op.valueMatches)) return 'mismatch';
  if (tx.error || op.error) return 'unknown';
  return 'match';
}

// A public transaction's outcome is independent of the optional data comparison.
function publicResult(tx) {
  if (tx.error) return 'unknown';
  if (!tx.hashMatches) return 'mismatch';
  return tx.successful ? 'public' : 'failed';
}

async function publicOperation(tx, hash, url) {
  if (!tx.hashMatches) return { error: 'No confirmed transaction for this hash' };
  if (!tx.successful) return { applicable: false, reason: 'The transaction failed.' };
  if (tx.operationCount !== 1) {
    return { applicable: false, reason: 'The transaction does not contain exactly one operation.' };
  }
  const op = operation(await read(url), hash);
  if (op.error) return op;
  if (!op.single || !op.hashMatches || !op.successful) {
    return { ...op, error: 'The operations response disagrees with the transaction.' };
  }
  if (op.type !== 'manage_data') {
    return { ...op, applicable: false, reason: 'OrbitProof compares account data only for manage_data writes.' };
  }
  if (op.value == null) {
    return { ...op, applicable: false, reason: 'This manage_data operation removed a key.' };
  }
  if (!op.dataWrite) return { ...op, error: 'Incomplete manage_data write' };
  return { ...op, applicable: true };
}

async function inspect(hash, proof = null) {
  const txUrl = HORIZON + '/transactions/' + hash;
  const sources = { rpc: RPC, transaction: txUrl, operations: txUrl + '/operations?limit=2' };
  const [health, lookup, txRead, opRead] = await Promise.all([
    rpc('getHealth'), rpc('getTransaction', { hash }),
    read(sources.transaction), proof ? read(sources.operations) : null
  ]);
  const tx = transaction(txRead, hash, proof);
  const op = proof ? operation(opRead, hash, proof) : await publicOperation(tx, hash, sources.operations);
  const result = proof ? proofResult(tx, op) : publicResult(tx);
  const ledger = tx.hashMatches ? tx.ledger : proof?.ledger;
  const window = history(health, ledger, tx.hashMatches ? 'horizon' : proof ? 'proof' : null);
  const rpcTx = rpcTransaction(lookup, hash, ledger, tx);

  // A receipt can still specify a current-state read after Horizon history disappears.
  let target;
  if (proof) {
    target = { account: proof.account, key: proof.key, encoded: btoa(proof.value) };
  } else if (op.applicable) {
    target = { account: op.sourceAccount, key: op.name, encoded: op.value };
  }
  let state;
  if (target) {
    sources.account = HORIZON + '/accounts/' + target.account;
    state = { applicable: true, ...accountData(await read(sources.account), target) };
  } else {
    state = op.error ? { error: op.error } : { applicable: false, reason: op.reason };
  }
  return {
    kind: proof ? 'orbitproof' : 'third-party', network: 'testnet', proof, hash, sources,
    checkedAt: new Date().toISOString(), horizonResult: result, tx, op, state, window, rpcTx
  };
}

export async function inspectTransaction(hash) {
  const id = typeof hash === 'string' ? hash.trim() : '';
  if (!isHash(id)) throw new Error('Enter a 64-character hexadecimal Testnet transaction hash.');
  return inspect(id.toLowerCase());
}

export const inspectPublic = () => inspectTransaction(PUBLIC_HASH);
export function verify(text) {
  const proof = parseProof(text);
  return inspect(proof.txHash.toLowerCase(), proof);
}
