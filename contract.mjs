// Shared by the browser and contract-check.mjs. Only public Testnet reads.
const RPC = 'https://soroban-testnet.stellar.org';
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const isLedger = n => Number.isInteger(n) && n > 0 && n <= 0xffffffff;

// SEP-23. A contract StrKey holds a version byte, 32 payload bytes and
// a little-endian CRC-16/XMODEM. All 280 bits are significant.
function instanceKey(id) {
  if (!/^C[A-Z2-7]{55}$/.test(id)) {
    throw new Error('Enter a 56-character Stellar contract ID starting with C.');
  }
  const bytes = new Uint8Array(35);
  let bits = 0, buffer = 0, index = 0;
  for (const ch of id) {
    buffer = (buffer << 5) | BASE32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[index++] = buffer >>> bits;
    }
  }
  if (bytes[0] !== (2 << 3)) throw new Error('Unexpected Stellar contract ID version.');
  let crc = 0;
  for (const byte of bytes.subarray(0, 33)) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = ((crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0)) & 0xffff;
    }
  }
  if (crc !== (bytes[33] | bytes[34] << 8)) {
    throw new Error('Contract ID checksum failed. Copy the full ID from the deployment.');
  }

  // LedgerKey XDR uses big-endian discriminants and a fixed-size contract ID.
  const key = new Uint8Array(48);
  const view = new DataView(key.buffer);
  view.setUint32(0, 6);   // CONTRACT_DATA
  view.setUint32(4, 1);   // SC_ADDRESS_TYPE_CONTRACT
  key.set(bytes.subarray(1, 33), 8);
  view.setUint32(40, 20); // SCV_LEDGER_KEY_CONTRACT_INSTANCE
  view.setUint32(44, 1);  // PERSISTENT
  return btoa(String.fromCharCode(...key));
}

function futureTime(value) {
  const iso = typeof value === 'string' ? value.trim() : '';
  const format = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
  const ms = format.test(iso) ? Date.parse(iso) : NaN;
  // Date.parse can silently roll an impossible day into the following month.
  const day = iso.slice(0, 10);
  if (!Number.isFinite(ms) || new Date(day).toISOString().slice(0, 10) !== day) {
    throw new Error('Use an ISO date and time with Z or a numeric UTC offset.');
  }
  if (ms <= Date.now()) throw new Error('Choose a time in the future.');
  return new Date(ms).toISOString();
}

async function rpc(method, params) {
  try {
    const response = await fetch(RPC, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: method, method, params }),
      cache: 'no-store', credentials: 'omit', redirect: 'error',
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) return { error: 'HTTP ' + response.status };
    const data = await response.json();
    if (data?.jsonrpc !== '2.0' || data.id !== method || data.error || !data.result) {
      return { error: 'Unexpected RPC response' };
    }
    return { result: data.result, observed: new Date().toISOString() };
  } catch (error) {
    return { error: error.name === 'TimeoutError' ? 'Timeout' : 'RPC read failed' };
  }
}

function readInstance(key, { result, observed = null, error = null }) {
  const out = {
    status: 'unavailable', key, observed, error, latestLedger: null,
    lastModifiedLedgerSeq: null, liveUntilLedgerSeq: null, remainingLedgers: null
  };
  if (error) return out;
  const { latestLedger, entries } = result;
  if (!isLedger(latestLedger) || !Array.isArray(entries)) {
    return { ...out, error: 'Incomplete ledger response' };
  }
  out.latestLedger = latestLedger;
  if (entries.length === 0) return { ...out, status: 'not-found' };
  const [entry] = entries;
  if (entries.length !== 1 || entry?.key !== key) {
    return { ...out, error: 'Unexpected instance key' };
  }
  const { liveUntilLedgerSeq: until, lastModifiedLedgerSeq: modified } = entry;
  if (isLedger(modified)) out.lastModifiedLedgerSeq = modified;
  if (until == null) return { ...out, status: 'no-ttl' };
  if (until !== 0 && !isLedger(until)) return { ...out, error: 'Invalid instance TTL' };
  out.liveUntilLedgerSeq = until;
  // A literal zero reports archival. A difference of zero is the last live ledger.
  if (until === 0) return { ...out, status: 'archived' };
  out.remainingLedgers = Math.max(0, until - latestLedger);
  out.status = until < latestLedger ? 'expired' : until === latestLedger ? 'last-ledger' : 'live';
  return out;
}

function readTiming({ result, observed = null, error = null }) {
  const out = {
    observed, error, status: null, oldestLedger: null, latestLedger: null,
    oldestClose: null, latestClose: null, secondsPerLedger: null,
    fastSeconds: null, slowSeconds: null
  };
  if (error) return out;
  const { oldestLedger, latestLedger } = result;
  const seconds = s => typeof s === 'string' && /^\d+$/.test(s) ? Number(s) : NaN;
  const oldest = seconds(result.oldestLedgerCloseTime);
  const latest = seconds(result.latestLedgerCloseTime);
  if (result.status !== 'healthy' || !isLedger(oldestLedger) || !isLedger(latestLedger) ||
      oldestLedger >= latestLedger || !Number.isSafeInteger(oldest) || oldest <= 0 ||
      !Number.isSafeInteger(latest) || latest <= oldest || !Number.isFinite(new Date(latest * 1000).getTime())) {
    return { ...out, error: 'No usable RPC close-time window' };
  }
  // N ledger closes span N - 1 intervals. The 10% scenarios are assumptions.
  const mean = (latest - oldest) / (latestLedger - oldestLedger);
  return {
    ...out, status: result.status, oldestLedger, latestLedger,
    oldestClose: new Date(oldest * 1000).toISOString(),
    latestClose: new Date(latest * 1000).toISOString(),
    secondsPerLedger: mean, fastSeconds: mean * 0.9, slowSeconds: mean * 1.1
  };
}

function assess(instance, timing, target, now) {
  const answer = (status, advice, estimate = null) => ({ status, advice, estimate });
  switch (instance.status) {
    case 'archived':
      return answer('expired', 'The RPC reports an archived instance. Check restoration options before the review.');
    case 'expired':
      return answer('expired', 'The last live ledger has passed. Check whether the instance can be restored.');
    case 'last-ledger':
      return answer('at-risk', 'The last live ledger has just closed. No future ledger remains under this TTL. Check restoration options.');
    case 'not-found':
      return answer('unknown', 'No instance was returned. Confirm the Testnet deployment and ID, then recheck.');
    case 'no-ttl':
      return answer('unknown', 'The instance came back without a TTL. Recheck before relying on it.');
    case 'unavailable':
      return answer('unknown', 'The instance could not be verified. Retry the Testnet read.');
  }

  // Anchor at the close time of getHealth's own ledger. The instance read
  // can have a different tip. Avoid extrapolating across stale or split reads.
  if (timing.error) return answer('unknown', 'Ledger timing is unavailable. Recheck before relying on the instance.');
  const close = Date.parse(timing.latestClose);
  const skew = Math.abs(timing.latestLedger - instance.latestLedger) * timing.secondsPerLedger;
  const steps = instance.liveUntilLedgerSeq + 1 - timing.latestLedger;
  if (Math.abs(now - close) > 60000 || skew > 60 || steps <= 0) {
    return answer('unknown', 'The reads do not give a fresh timing estimate. Check your clock and retry.');
  }
  const project = seconds => new Date(close + Math.round(steps * seconds * 1000));
  const early = project(timing.fastSeconds);
  const late = project(timing.slowSeconds);
  if (!Number.isFinite(late.getTime()) || late <= now) {
    return answer('unknown', 'The projected window is unusable. Recheck the latest ledger.');
  }
  const estimate = {
    earliestISO: early.toISOString(), expectedISO: project(timing.secondsPerLedger).toISOString(),
    latestISO: late.toISOString()
  };
  if (target >= late) {
    return answer('at-risk', 'The instance may expire by your target. Review its TTL extension options now.', estimate);
  }
  if (target >= early) {
    return answer('uncertain', 'Your target falls within the estimated expiry window. Consider extending the instance lifetime before review.', estimate);
  }
  return answer('likely-live', 'The instance is likely to stay live through your target. Recheck close to the review.', estimate);
}

export async function inspectContract(contractId, targetISO) {
  contractId = typeof contractId === 'string' ? contractId.trim() : '';
  const key = instanceKey(contractId);
  targetISO = futureTime(targetISO);
  const [entries, health] = await Promise.all([
    rpc('getLedgerEntries', { keys: [key] }), rpc('getHealth')
  ]);
  const instance = readInstance(key, entries);
  const timing = readTiming(health);
  const now = Date.now();
  const target = Date.parse(targetISO);
  if (target <= now) throw new Error('The target passed during the check. Choose a future time.');
  return {
    network: 'testnet', contractId, targetISO, checkedAt: new Date(now).toISOString(),
    ...assess(instance, timing, target, now), instance, timing, sources: { rpc: RPC },
    limitations: 'Instance only. Wasm, other state and successful execution are unchecked. The range assumes ±10% around the measured mean. TTL changes, restoration or a Testnet reset can change the outcome.'
  };
}
