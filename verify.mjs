// Shared by the static page and the CLI. No endpoint is read from the receipt.
export const HORIZON = 'https://horizon-testnet.stellar.org';
export const RPC = 'https://soroban-testnet.stellar.org';
export const REPOSITORY = 'https://github.com/realNaruto64/OrbitProof';
export const KEY = 'orbitproof.v1';

// This public transaction belongs to someone else. It can never verify OrbitProof.
const PUBLIC_HASH = '6089fa74fcf6f870f50cab292b6dd84fadb0a8503d23bb40b1f13f50de59d416';
const isAccount = value => typeof value === 'string' && /^G[A-Z2-7]{55}$/.test(value);
const isLedger = n => Number.isSafeInteger(n) && n > 0 && n <= 0xffffffff;

export function parseProof(text) {
  const p = JSON.parse(text);
  if (p?.network !== 'testnet' || p.repository !== REPOSITORY || p.key !== KEY ||
      !isAccount(p.account) || !isLedger(p.ledger) || Object.keys(p).length !== 7 ||
      typeof p.value !== 'string' || !/^[a-f0-9]{40}$/i.test(p.value) ||
      typeof p.txHash !== 'string' || !/^[a-f0-9]{64}$/i.test(p.txHash)) {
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
    if (!res.ok) return { error: 'HTTP ' + res.status };
    const data = await res.json();
    return { data, observed: new Date().toISOString() };
  } catch (err) {
    return { error: err.name === 'TimeoutError' ? 'Timeout' : 'Read failed' };
  }
}

async function rpc(method, params) {
  const { data, error, observed } = await read(RPC, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: method, method, params })
  });
  if (error) return { error };
  if (data?.id !== method || data.jsonrpc !== '2.0' || data.error || !data.result) {
    return { error: 'RPC read failed' };
  }
  return { data: data.result, observed };
}

function time(seconds) {
  const ms = Number(seconds) * 1000;
  return ms > 0 && Number.isFinite(new Date(ms).getTime()) ? new Date(ms).toISOString() : null;
}

function history({ data, error, observed }, ledger) {
  if (error) return { error };
  const { status, oldestLedger, latestLedger, ledgerRetentionWindow } = data;
  if (!isLedger(oldestLedger) || !isLedger(latestLedger) || oldestLedger > latestLedger) {
    return { error: 'No usable RPC bounds' };
  }
  const position = !ledger ? 'unknown' : ledger < oldestLedger ? 'before'
    : ledger > latestLedger ? 'after' : 'inside';
  return {
    status, oldestLedger, latestLedger, ledgerRetentionWindow,
    retained: latestLedger - oldestLedger + 1,
    oldestClose: time(data.oldestLedgerCloseTime),
    latestClose: time(data.latestLedgerCloseTime),
    position, observed
  };
}

function rpcTransaction({ data, error, observed }, hash, ledger) {
  if (error) return { error };
  const { status, txHash, oldestLedger, latestLedger } = data;
  if (!['NOT_FOUND', 'SUCCESS', 'FAILED'].includes(status) || txHash !== hash) {
    return { error: 'Unexpected RPC transaction response' };
  }
  if (status === 'NOT_FOUND') {
    const predatesLookup = isLedger(oldestLedger) && isLedger(ledger) && ledger < oldestLedger;
    return { status, oldestLedger, latestLedger, predatesLookup, observed };
  }
  if (!isLedger(data.ledger)) return { error: 'Missing RPC transaction ledger' };
  return {
    status, ledger: data.ledger, ledgerMatches: ledger ? ledger === data.ledger : null,
    createdAt: time(data.createdAt), oldestLedger, latestLedger, observed
  };
}

function transaction({ data, error, observed }, hash, proof) {
  if (error) return { error };
  if (!isLedger(data?.ledger) || !Number.isFinite(Date.parse(data.created_at))) {
    return { error: 'Incomplete Horizon transaction' };
  }
  return {
    hashMatches: data.hash === hash, successful: data.successful === true,
    ledger: data.ledger, createdAt: data.created_at, operationCount: data.operation_count,
    ledgerMatches: proof ? data.ledger === proof.ledger : null, observed
  };
}

function operation({ data, error, observed }, hash, proof) {
  if (error) return { error };
  const rows = data?._embedded?.records;
  if (!Array.isArray(rows)) return { error: 'Missing operation list' };
  if (rows.length !== 1) return { single: false, observed };
  const [op] = rows;
  const matches = proof ? {
    accountMatches: op.source_account === proof.account,
    keyMatches: op.name === proof.key,
    // Match the 40 ASCII characters exactly, not the 20 raw bytes of a Git hash.
    valueMatches: op.value === btoa(proof.value)
  } : {};
  return {
    single: true, hashMatches: op.transaction_hash === hash,
    successful: op.transaction_successful === true, type: op.type,
    dataWrite: op.type === 'manage_data' && isAccount(op.source_account)
      && typeof op.name === 'string' && typeof op.value === 'string',
    ...matches, observed
  };
}

function accountData({ data, error, observed }, target) {
  if (error) return { error };
  if (data?.account_id !== target.account || !data.data || typeof data.data !== 'object') {
    return { error: 'Incomplete Horizon account' };
  }
  const current = !Object.hasOwn(data.data, target.key) ? 'missing'
    : data.data[target.key] === target.encoded ? 'same' : 'different';
  return { current, observed };
}

function historicalResult(tx, op, proof) {
  if (!tx.error && (!tx.hashMatches || !tx.successful || tx.operationCount !== 1 ||
      (proof && !tx.ledgerMatches))) return 'mismatch';
  if (!op.error && (!op.single || !op.hashMatches || !op.successful || !op.dataWrite ||
      (proof && !(op.accountMatches && op.keyMatches && op.valueMatches)))) return 'mismatch';
  if (tx.error || op.error) return 'unknown';
  return proof ? 'match' : 'public';
}

async function inspect(proof) {
  const hash = proof ? proof.txHash.toLowerCase() : PUBLIC_HASH;
  const txUrl = HORIZON + '/transactions/' + hash;
  const sources = { rpc: RPC, transaction: txUrl, operations: txUrl + '/operations?limit=2' };
  const [health, lookup, txRead, opRead] = await Promise.all([
    rpc('getHealth'), rpc('getTransaction', { hash }),
    read(sources.transaction), read(sources.operations)
  ]);
  const tx = transaction(txRead, hash, proof);
  const op = operation(opRead, hash, proof);
  const result = historicalResult(tx, op, proof);
  const ledger = tx.hashMatches ? tx.ledger : proof?.ledger;
  const window = history(health, ledger);
  const rpcTx = rpcTransaction(lookup, hash, ledger);

  // A receipt can still specify a current-state read after Horizon history disappears.
  let target;
  if (proof) {
    target = { account: proof.account, key: proof.key, encoded: btoa(proof.value) };
  } else if (result === 'public') {
    const record = opRead.data._embedded.records[0];
    target = { account: record.source_account, key: record.name, encoded: record.value };
  }
  let state = { error: 'No confirmed public operation to compare' };
  if (target) {
    sources.account = HORIZON + '/accounts/' + target.account;
    state = accountData(await read(sources.account), target);
  }
  return {
    kind: proof ? 'orbitproof' : 'third-party', proof, hash, sources,
    checkedAt: new Date().toISOString(), horizonResult: result, tx, op, state, window, rpcTx
  };
}

export const inspectPublic = () => inspect(null);
export const verify = text => inspect(parseProof(text));
