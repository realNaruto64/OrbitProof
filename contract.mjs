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

function targetTime(value) {
  const iso = typeof value === 'string' ? value.trim() : '';
  const format = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
  const ms = format.test(iso) ? Date.parse(iso) : NaN;
  // Date.parse can silently roll an impossible day into the following month.
  const day = iso.slice(0, 10);
  if (!Number.isFinite(ms) || new Date(day).toISOString().slice(0, 10) !== day) {
    throw new Error('Use an ISO date and time with Z or a numeric UTC offset.');
  }
  return new Date(ms).toISOString();
}

// A single 64 KiB data entry or 128 KiB Wasm plus Base64 and the RPC envelope.
// Count bytes from the decoded stream even when Content-Length is missing.
const MAX_BYTES = { health: 4096, instance: 96 * 1024, code: 176 * 1024 };

async function rpc(method, limit, params) {
  try {
    const response = await fetch(RPC, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: method, method, params }),
      cache: 'no-store', credentials: 'omit', redirect: 'error',
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000)
    });
    if (!response.ok || Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel();
      return { error: response.ok ? 'RPC response too large' : 'HTTP ' + response.status };
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let size = 0, text = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) return { error: 'RPC response too large' };
        text += decoder.decode(value, { stream: true });
      }
    } finally {
      await reader.cancel();
    }
    const data = JSON.parse(text + decoder.decode());
    if (data?.jsonrpc !== '2.0' || data.id !== method || data.error || !data.result) {
      return { error: 'Unexpected RPC response' };
    }
    return { result: data.result, observed: new Date().toISOString() };
  } catch (error) {
    return { error: error.name === 'TimeoutError' ? 'Timeout' : 'RPC read failed' };
  }
}

function readEntry(key, { result, observed = null, error = null }, name) {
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
    return { ...out, error: 'Unexpected ' + name + ' key' };
  }
  const { liveUntilLedgerSeq: until, lastModifiedLedgerSeq: modified } = entry;
  if (isLedger(modified)) out.lastModifiedLedgerSeq = modified;
  if (until == null) return { ...out, status: 'no-ttl' };
  if (until !== 0 && !isLedger(until)) return { ...out, error: 'Invalid ' + name + ' TTL' };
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

function assess(entry, timing, target, now, name) {
  const answer = (status, advice, estimate = null) => ({ status, advice, estimate });
  // Use the time after the last read, even when the target was initially ahead.
  if (target <= now) {
    return answer('target-passed', 'Current ledger entries cannot establish past availability. Choose a future target for a forecast.');
  }
  switch (entry.status) {
    case 'archived':
      return answer('expired', `The RPC reports an archived ${name}. Check restoration options before the review.`);
    case 'expired':
      return answer('expired', `The last live ledger has passed. Check whether the ${name} can be restored.`);
    case 'last-ledger':
      return answer('at-risk', 'The last live ledger has just closed. No future ledger remains under this TTL. Check restoration options.');
    case 'not-found':
      return answer('unknown', `No ${name} was returned. Confirm the Testnet deployment and ID, then recheck.`);
    case 'no-ttl':
      return answer('unknown', `The ${name} came back without a TTL. Recheck before relying on it.`);
    case 'unavailable':
      return answer('unknown', `The ${name} could not be verified. Retry the Testnet read.`);
  }

  // Anchor at the close time of getHealth's own ledger. Each entry read
  // can have a different tip. Avoid extrapolating across stale or split reads.
  if (timing.error) return answer('unknown', `Ledger timing is unavailable. Recheck before relying on the ${name}.`);
  const close = Date.parse(timing.latestClose);
  const skew = Math.abs(timing.latestLedger - entry.latestLedger) * timing.secondsPerLedger;
  const steps = entry.liveUntilLedgerSeq + 1 - timing.latestLedger;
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
    return answer('at-risk', `The ${name} may expire by your target. Review its TTL extension options now.`, estimate);
  }
  if (target >= early) {
    return answer('uncertain', `Your target falls within the estimated expiry window. Consider extending the ${name} lifetime before review.`, estimate);
  }
  return answer('likely-live', `The ${name} is likely to stay live through your target. Recheck close to the review.`, estimate);
}

// getLedgerEntries returns LedgerEntryData. Only the fixed XDR header is
// needed. Never interpret instance storage or compile the opaque Wasm bytes.
function header(xdr) {
  if (typeof xdr !== 'string' || xdr.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(xdr)) {
    throw new Error('Invalid entry encoding');
  }
  const length = xdr.length / 4 * 3 - (xdr.endsWith('==') ? 2 : xdr.endsWith('=') ? 1 : 0);
  if (length % 4) throw new Error('Unaligned entry XDR');
  // 136 Base64 characters cover even the 100-byte header of a Wasm instance with storage.
  const bytes = atob(xdr.slice(0, 136));
  const view = new DataView(Uint8Array.from(bytes, c => c.charCodeAt(0)).buffer);
  return { bytes, length, word: offset => view.getUint32(offset) };
}

function executable(key, xdr) {
  const { bytes, length, word } = header(xdr);
  // ContractDataEntry inserts ExtensionPoint before the address, key and
  // durability from LedgerKey.contractData. Then SCV_CONTRACT_INSTANCE (19).
  if (word(0) !== 6 || word(4) !== 0 || bytes.slice(8, 52) !== atob(key).slice(4) || word(52) !== 19) {
    throw new Error('Unexpected instance XDR');
  }
  const type = word(56);
  if (type !== 0 && type !== 1) return { kind: 'unknown' };
  // The optional storage map follows the executable, including its Wasm hash.
  const storage = type === 0 ? 92 : 60;
  const present = word(storage);
  if (present > 1 || (present === 0 && length !== storage + 4) ||
      (present === 1 && word(storage + 4) * 8 > length - storage - 8)) {
    throw new Error('Incomplete instance XDR');
  }
  if (type === 1) return { kind: 'asset' };
  const raw = bytes.slice(60, 92);
  return {
    kind: 'wasm',
    hash: Array.from(raw, c => c.charCodeAt(0).toString(16).padStart(2, '0')).join(''),
    key: btoa('\x00\x00\x00\x07' + raw) // LedgerKey.contractCode = 7 + Hash
  };
}

function matchesCode(key, xdr) {
  const { bytes, length, word } = header(xdr);
  if (word(0) !== 7) return false;
  // ContractCodeEntry v1 adds two ExtensionPoints and ten cost counters.
  const version = word(4);
  if (version !== 0 && !(version === 1 && word(8) === 0 && word(12) === 0)) return false;
  const start = version === 0 ? 8 : 56;
  const size = word(start + 32);
  return bytes.slice(start, start + 32) === atob(key).slice(4) &&
    length === start + 36 + Math.ceil(size / 4) * 4;
}

async function inspectCode(instance, entries) {
  const code = {
    kind: 'unknown', status: 'unknown', hash: null, entry: null, estimate: null,
    error: null, advice: 'Recheck the instance to identify its executable.'
  };
  if (instance.error || instance.status === 'not-found') {
    return { ...code, error: instance.error ?? 'No instance returned' };
  }
  try {
    const { kind, hash, key } = executable(instance.key, entries.result.entries[0].xdr);
    if (kind === 'asset') {
      return {
        ...code, kind, status: 'not-required',
        advice: 'Stellar runs this asset contract directly. No separate Wasm entry is required.'
      };
    }
    if (kind !== 'wasm') {
      return { ...code, error: 'Unsupported executable type', advice: 'Check the executable reference separately.' };
    }
    code.kind = kind;
    code.hash = hash;
    const response = await rpc('getLedgerEntries', MAX_BYTES.code, { keys: [key] });
    const entry = readEntry(key, response, 'code');
    if (!entry.error && entry.status !== 'not-found' && !matchesCode(key, response.result.entries[0].xdr)) {
      throw new Error('Unexpected code XDR');
    }
    return { ...code, entry, error: entry.error };
  } catch {
    return code.kind === 'wasm'
      ? { ...code, error: 'Invalid code entry', advice: 'Recheck the Wasm entry on Testnet.' }
      : { ...code, error: 'Invalid contract instance XDR' };
  }
}

function reviewFirst(instance, code) {
  if (code.kind === 'asset') return 'instance';
  const a = instance.liveUntilLedgerSeq, b = code.entry?.liveUntilLedgerSeq;
  if (a == null || b == null) return 'unknown';
  // Zero signals archival. It cannot tell us when either entry expired.
  if (a === b || (a <= instance.latestLedger && b <= code.entry.latestLedger)) return 'both';
  return a < b ? 'instance' : 'code';
}

function reviewStatus(instanceStatus, code) {
  if (instanceStatus === 'target-passed' || code.kind === 'asset') return instanceStatus;
  // A known expiry or risk remains actionable when the other read is missing.
  for (const status of ['expired', 'at-risk', 'unknown', 'uncertain']) {
    if (instanceStatus === status || code.status === status) return status;
  }
  return instanceStatus === 'likely-live' && code.status === 'likely-live' ? 'likely-live' : 'unknown';
}

export async function inspectContract(contractId, targetISO) {
  contractId = typeof contractId === 'string' ? contractId.trim() : '';
  const key = instanceKey(contractId);
  targetISO = targetTime(targetISO);
  const [entries, health] = await Promise.all([
    rpc('getLedgerEntries', MAX_BYTES.instance, { keys: [key] }), rpc('getHealth', MAX_BYTES.health)
  ]);
  const instance = readEntry(key, entries, 'instance');
  const timing = readTiming(health);
  const code = await inspectCode(instance, entries);
  const now = Date.now();
  const target = Date.parse(targetISO);
  const assessment = assess(instance, timing, target, now, 'instance');
  if (code.entry) Object.assign(code, assess(code.entry, timing, target, now, 'Wasm entry'));
  return {
    network: 'testnet', contractId, targetISO, checkedAt: new Date(now).toISOString(),
    ...assessment, instance, timing, code, reviewFirst: reviewFirst(instance, code),
    reviewStatus: reviewStatus(assessment.status, code), sources: { rpc: RPC },
    limitations: 'Review covers the instance and its direct Wasm entry when applicable. Other state and execution are unchecked. The range assumes ±10% around the measured mean. TTL changes, restoration or a Testnet reset can change the outcome.'
  };
}
