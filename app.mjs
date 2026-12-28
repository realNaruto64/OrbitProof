import { inspectContract } from './contract.mjs';
import { inspectPublic, inspectTransaction, parseProof, REPOSITORY, verify } from './verify.mjs';

const el = id => document.getElementById(id);
const put = (id, value) => { el(id).textContent = value; };
const count = n => n == null ? 'Unavailable' : n.toLocaleString('en-US');
const date = (value, withTime = true) => value ? new Date(value).toLocaleString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  ...(withTime ? { hour: '2-digit', minute: '2-digit', second: '2-digit' } : {})
}) + (withTime ? ' UTC' : '') : 'Time unavailable';

const weekAhead = () => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16);
let suggestedTarget = weekAhead();
const contractIntro = el('intro').textContent;
const examples = [...document.querySelectorAll('[data-id]')];
const docs = 'https://developers.stellar.org/docs/';
const references = [
  'learn/fundamentals/stellar-data-structures/assets',
  'build/guides/conventions/verify-deployed-contract',
  'tools/cli/stellar-cli'
];
const methods = docs + 'data/apis/rpc/api-reference/methods/';
const methodDocs = name => ({ [name + ' docs']: methods + name });
const exampleFor = id => examples.find(button => button.dataset.id === id);

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function finding(title, value, detail, links = {}) {
  const row = document.createElement('div');
  const note = element('p', detail);
  for (const [name, url] of Object.entries(links)) {
    if (!url) continue;
    const a = element('a', name);
    a.href = url;
    a.target = '_blank';
    a.rel = 'noreferrer';
    note.append(' ', a);
  }
  row.append(element('h3', title), element('strong', value), note);
  el('findings').append(row);
}

function field(key, value) {
  if (value != null) el('values').append(element('dt', key), element('dd', value));
}

function forecast({ estimate, label }, timing, targetISO) {
  el('range').hidden = !estimate;
  if (!estimate) return;
  const start = Math.min(Date.parse(timing.latestClose), Date.parse(targetISO));
  const end = Math.max(Date.parse(estimate.latestISO), Date.parse(targetISO));
  const position = iso => 100 * (Date.parse(iso) - start) / (end - start);
  el('range').dataset.position = 'forecast';
  el('pin').hidden = el('band').hidden = false;
  el('pin').style.left = position(targetISO) + '%';
  el('band').style.left = position(estimate.earliestISO) + '%';
  el('band').style.right = (100 - position(estimate.latestISO)) + '%';
  put('start', start === Date.parse(timing.latestClose) ? 'Latest close' : 'Target');
  put('old', '');
  put('oldDate', date(start));
  put('end', label + ' expiry estimate');
  put('latest', '');
  const early = date(estimate.earliestISO, false).replaceAll(' ', '\u00a0');
  const late = date(estimate.latestISO, false).replaceAll(' ', '\u00a0');
  const times = estimate.earliestISO.slice(11, 19) + ' – ' + estimate.latestISO.slice(11, 19);
  put('latestDate', (early === late ? early + ', ' + times : early + ' – ' + late) + ' UTC');
}

function expiryOrder({ instance, code, reviewFirst }) {
  if (code.kind === 'asset') return 'Built-in asset code has no separate expiry.';
  if (reviewFirst === 'unknown') return '';
  if (reviewFirst === 'both') return 'The instance and Wasm code share the same last live ledger.';
  const gap = Math.abs(instance.liveUntilLedgerSeq - code.entry.liveUntilLedgerSeq);
  const lead = count(gap) + (gap === 1 ? ' ledger' : ' ledgers');
  return reviewFirst === 'code' ? 'Wasm code expires ' + lead + ' before the instance.'
    : 'The instance expires ' + lead + ' before the Wasm code.';
}

function contractVerdict(report) {
  const { instance, code, reviewFirst, reviewStatus, targetISO } = report;
  const asset = code.kind === 'asset';
  const label = { instance: 'Instance', code: 'Wasm', both: 'Shared' }[reviewFirst];
  const result = (title, summary, estimate = null) => ({ title, summary, estimate, label });
  const missing = report.status === 'unknown' ? 'Instance lifetime unconfirmed'
    : code.status === 'unknown' ? 'Code lifetime unconfirmed' : '';

  if (reviewStatus === 'target-passed') {
    const state = entry => ({
      live: 'live', archived: 'archived', expired: 'past its last live ledger',
      'last-ledger': 'at its last live ledger'
    })[entry?.status] ?? 'unconfirmed';
    const wasm = asset ? '' : ' The Wasm code is ' + state(code.entry) + '.';
    return result('Current state only', 'The instance is ' + state(instance) + ' now.' + wasm
      + ' Past availability is unknown.');
  }
  if (reviewStatus === 'expired') {
    if (report.status === 'expired' && code.status === 'expired') {
      // Two archival markers do not imply simultaneous expiry.
      const archived = instance.status === 'archived' && code.entry.status === 'archived';
      return result(archived ? 'Instance and Wasm code archived' : 'Both lifetimes have ended',
        'Check restoration for both.' + (archived ? ' The RPC does not say which expired first.' : ''));
    }
    const name = report.status === 'expired' ? 'Instance' : 'Wasm code';
    const entry = report.status === 'expired' ? instance : code.entry;
    return result(name + (entry.status === 'archived' ? ' archived' : ' past its last live ledger'),
      (missing ? missing + '. ' : '') + 'Check restoration options before relying on this contract.');
  }
  if (instance.status === 'not-found') {
    return result('No instance returned', 'Confirm the Testnet ID and deployment. An empty result cannot prove archival.');
  }

  const order = expiryOrder(report);
  if (reviewStatus === 'unknown') {
    const known = report.status === 'unknown' ? code : report;
    const retry = known.status === 'uncertain' ? known.advice : 'Recheck before relying on this contract.';
    const both = report.status === 'unknown' && code.status === 'unknown';
    return result(both ? 'Lifetimes unconfirmed' : missing, [order, retry].filter(Boolean).join(' '));
  }
  if (reviewStatus === 'at-risk' && missing) {
    const risk = report.status === 'at-risk' ? report : code;
    const name = risk === code ? 'Wasm code' : 'Instance';
    const advice = risk.estimate ? 'Review extension options now.' : risk.advice;
    return result(name + ' may expire by your target', [missing + '.', order, advice].filter(Boolean).join(' '));
  }

  const focus = reviewFirst === 'code' ? code : report;
  const title = {
    'likely-live': asset ? 'Likely live at your target' : 'Both likely live at your target',
    'at-risk': !asset && report.status === 'at-risk' && code.status === 'at-risk'
      ? 'Both may expire by your target' : label + ' may expire by your target',
    uncertain: 'Target overlaps estimated expiry'
  }[reviewStatus];
  let next = reviewStatus === 'likely-live' ? 'Recheck near your target.' : 'Review lifetime extensions now.';
  if (!focus.estimate) next = focus.advice;
  if (asset && reviewStatus === 'likely-live') {
    const days = Math.floor((Date.parse(focus.estimate.earliestISO) - Date.parse(targetISO)) / 86400000);
    if (days >= 1) next = 'The early estimate is ' + count(days) + (days === 1 ? ' day' : ' days') + ' past your target.';
  }
  return result(title, order + ' ' + next, focus.estimate);
}

function entryFinding(name, entry) {
  const label = {
    live: 'Live', 'last-ledger': 'Last live ledger', expired: 'Past last live ledger',
    archived: 'Archived', 'not-found': 'No entry returned', 'no-ttl': 'Lifetime unavailable',
    unavailable: 'Read unavailable'
  }[entry.status];
  const until = entry.liveUntilLedgerSeq;
  let evidence = entry.error ?? 'The RPC did not supply a lifetime.';
  if (until > 0) evidence = 'Last live ledger ' + count(until) + ' (inclusive). '
    + count(entry.remainingLedgers) + ' ledgers left.';
  if (until === 0) evidence = 'Archival marker returned (liveUntilLedgerSeq = 0).';
  if (entry.status === 'not-found') evidence = 'The RPC found no match for this key.';
  finding(name + ' now', label, evidence, methodDocs('getLedgerEntries'));
}

function targetFinding(name, { estimate, status }) {
  if (!estimate) return;
  const outlook = { 'likely-live': 'Likely live', 'at-risk': 'May expire', uncertain: 'Uncertain' }[status];
  finding(name + ' at target', outlook, 'Estimated expiry at the average pace is ' + date(estimate.expectedISO) + '.');
}

function entryDetails(name, entry, estimate) {
  field(name + ' key (XDR)', entry.key);
  field(name + ' read', date(entry.observed));
  field(name + ' read ledger', entry.latestLedger);
  field(name + ' last modified', entry.lastModifiedLedgerSeq);
  field(name + ' liveUntilLedgerSeq', entry.liveUntilLedgerSeq);
  if (estimate) {
    field(name + ' early estimate', date(estimate.earliestISO));
    field(name + ' mean estimate', date(estimate.expectedISO));
    field(name + ' late estimate', date(estimate.latestISO));
  }
}

function showContract(report) {
  const { contractId, targetISO, instance, timing, estimate, code } = report;
  const example = exampleFor(contractId);
  const verdict = contractVerdict(report);
  put('verdict', verdict.title);
  put('summary', verdict.summary);
  const passed = report.reviewStatus === 'target-passed';
  put('position', passed ? 'Target has passed' : 'Your target');
  put('span', date(targetISO));
  el('nextWeek').hidden = !passed;
  put('exitHint', passed ? 'This target has passed. The CLI returns current readings and exits with code 1.'
    : 'With --review, the exit code reflects the instance and any required Wasm code.');
  forecast(verdict, timing, targetISO);

  entryFinding('Instance', instance);
  if (code.entry) entryFinding('Wasm code', code.entry);
  else if (code.kind !== 'asset') finding('Code', 'Unconfirmed', code.advice);
  targetFinding('Instance', report);
  targetFinding('Wasm', code);
  if (estimate || code.estimate) {
    finding('Ledger timing', timing.secondsPerLedger.toFixed(2) + ' s per ledger',
      'Estimates use intervals 10% shorter and longer than this average.', methodDocs('getHealth'));
  } else if (timing.error) {
    finding('Ledger timing', 'Unavailable', timing.error, methodDocs('getHealth'));
  }
  if (example) {
    finding('Example source', example.textContent, 'Stellar documents this ID. Each check reads Testnet again.',
      { 'View example': docs + references[examples.indexOf(example)] });
  }
  put('scope', 'Other storage and dependent contracts can expire separately. This check does not run the contract. '
    + 'Extensions, restoration or a Testnet reset can change the result.');
  field('Contract ID', contractId);
  field('Target time (UTC)', targetISO);
  field('RPC endpoint', report.sources.rpc);
  entryDetails('Instance', instance, estimate);
  field('Code type', { asset: 'Built-in asset', wasm: 'Wasm', unknown: 'Unknown' }[code.kind]);
  field('Wasm hash', code.hash);
  if (code.entry) entryDetails('Wasm', code.entry, code.estimate);
  field('getHealth read', date(timing.observed));
  if (timing.oldestLedger != null) {
    field('Timing sample start', count(timing.oldestLedger) + ' · ' + date(timing.oldestClose));
    field('Timing sample end', count(timing.latestLedger) + ' · ' + date(timing.latestClose));
  }
  el('command').replaceChildren('node contract-check.mjs ', element('span', '--review'),
    ' ' + contractId + ' ', element('span', targetISO));
}

const relation = {
  before: 'Outside RPC history', inside: 'Inside RPC history',
  after: 'Ahead of this RPC node', unknown: 'History range unconfirmed'
};

function drawHistory({ tx, window: w }) {
  const { ledger, position } = w;
  const label = tx.hashMatches ? 'Ledger ' : 'Claimed ledger ';
  put('position', ledger ? label + count(ledger) : 'Ledger unavailable');
  put('span', tx.hashMatches ? date(tx.createdAt) : 'Inclusion time unconfirmed');
  el('range').hidden = Boolean(w.error);
  if (w.error) return;
  el('band').hidden = true;
  el('range').dataset.position = position;
  put('start', 'Oldest');
  put('end', 'Latest');
  put('old', count(w.oldestLedger));
  put('latest', count(w.latestLedger));
  put('oldDate', date(w.oldestClose));
  put('latestDate', date(w.latestClose));
  el('pin').hidden = !ledger;
  if (position === 'inside') {
    const fraction = (ledger - w.oldestLedger) / Math.max(1, w.latestLedger - w.oldestLedger);
    el('pin').style.left = fraction * 100 + '%';
  } else {
    el('pin').style.removeProperty('left');
  }
}

function showHistory(report) {
  const { proof, hash, sources, tx, op, state, window: w, rpcTx, horizonResult: result } = report;
  el('nextWeek').hidden = true;
  const conflict = rpcTx.ledgerMatches === false || rpcTx.statusMatches === false;
  const history = relation[w.position ?? 'unknown'];
  const current = {
    same: 'The account still holds the same value.',
    different: 'The value differs now. A later write can change it without undoing the original transaction.',
    missing: 'The key is absent now. A later operation can remove it.'
  }[state.current] ?? (state.applicable === false ? '' : 'Current account data is unconfirmed.');
  const title = {
    public: history, failed: 'Transaction failed', unknown: 'Transaction unconfirmed',
    match: state.current === 'same' ? 'Write and value match' : 'Original write matches',
    mismatch: proof ? 'Receipt mismatch' : 'Transaction hash mismatch'
  }[result];
  const detail = {
    public: 'Horizon records a successful transaction. ' + current,
    failed: 'Horizon records a failed transaction. ' + history + '.',
    unknown: 'Horizon could not confirm this transaction. Check the hash and try again.',
    match: 'Commit ' + proof?.value.slice(0, 7) + '. ' + history + '. ' + current,
    mismatch: 'Review the Horizon evidence and the expected record below.'
  }[result];
  put('verdict', conflict ? 'Sources disagree' : title);
  put('summary', conflict ? 'RPC and Horizon disagree on the transaction status or ledger. Compare both reads.' : detail);
  drawHistory(report);

  const mismatches = [
    [tx.hashMatches, 'transaction hash'], [tx.successful, 'transaction success'],
    [tx.ledgerMatches, 'ledger'], [tx.error ? null : tx.operationCount === 1, 'operation count'],
    [op.single, 'single operation'], [op.hashMatches, 'operation hash'],
    [op.successful, 'operation success'], [op.dataWrite, 'manage_data write'],
    [op.accountMatches, 'source account'], [op.keyMatches, 'key'], [op.valueMatches, 'value']
  ].filter(([ok]) => ok === false).map(([, name]) => name);
  const description = {
    public: op.applicable ? 'One successful manage_data write.'
      : count(tx.operationCount) + (tx.operationCount === 1 ? ' operation.' : ' operations.'),
    failed: 'Horizon marked the transaction unsuccessful.',
    match: 'The account, key, commit and ledger match.',
    mismatch: proof ? 'Check ' + mismatches.join(', ') + '.' : 'The returned hash differs from the input.',
    unknown: (tx.error ?? op.error) + '. History could not be verified.'
  }[result];
  if (proof) {
    finding('OrbitProof receipt', 'Commit ' + proof.value.slice(0, 7), 'Compare the full commit ID with the receipt.',
      { 'Receipt JSON': './proof.json', 'GitHub commit': REPOSITORY + '/commit/' + proof.value });
  }
  finding(proof ? 'Horizon write' : 'Horizon', {
    match: 'Matches', public: 'Succeeded', failed: 'Failed', mismatch: 'Mismatch', unknown: 'Unconfirmed'
  }[result], description, { Transaction: sources.transaction, Operations: sources.operations });

  const offset = {
    before: count(w.oldestLedger - w.ledger) + ' ledgers before the oldest (dot off scale).',
    inside: count(w.ledger - w.oldestLedger) + ' ledgers from the oldest.',
    after: count(w.ledger - w.latestLedger) + ' ledgers after the latest (dot off scale).',
    unknown: 'Transaction ledger unavailable.'
  }[w.position];
  finding('RPC history', w.error ? 'Unavailable' : count(w.retained) + ' ledgers',
    w.error ?? offset, methodDocs('getHealth'));
  const missing = rpcTx.predatesLookup && w.position === 'before'
    ? 'This ledger predates both RPC history windows. An earlier success can still appear in Horizon.'
    : 'No entry was returned. Check again before drawing conclusions about this transaction.';
  const rpcDetail = rpcTx.error ?? (rpcTx.status === 'NOT_FOUND'
    ? missing : 'RPC returned ledger ' + count(rpcTx.ledger) + '.');
  finding('RPC lookup', rpcTx.status ?? 'Unavailable', rpcDetail, methodDocs('getTransaction'));
  const comparison = { same: 'Same value', different: 'Different value', missing: 'Key absent' };
  finding('Account data now', state.applicable === false ? 'Not applicable' : comparison[state.current] ?? 'Unconfirmed',
    state.error ?? state.reason ?? (proof ? 'Compared with the commit in proof.json.'
      : 'Compared with the original write.'), { Account: sources.account });
  if (w.status && w.status !== 'healthy') finding('RPC health', w.status, 'Recheck when the node recovers.');

  field('Transaction hash', hash);
  field('RPC endpoint', sources.rpc);
  for (const [name, data] of Object.entries({ Horizon: tx, Operations: op, Account: state, getHealth: w, getTransaction: rpcTx })) {
    if (data.observed) field(name + ' read', date(data.observed));
  }
  field('Lookup oldest', rpcTx.oldestLedger);
  field('Lookup latest', rpcTx.latestLedger);
  if (proof) {
    field('Claimed ledger', count(proof.ledger));
    field('Commit', proof.value);
    field('Repository', proof.repository);
  }
  field('Account', proof?.account ?? op.sourceAccount);
  field('Data key', proof?.key ?? op.name);
  field('Original Base64', op.value);
  field('Current Base64', state.value);
  put('scope', proof
    ? 'The receipt identifies a source revision. It cannot prove authorship, publication or which revision is deployed.'
    : 'Public transaction only. This lookup cannot verify an OrbitProof receipt or predict a contract lifetime.');
  put('command', 'node check.mjs' + (proof ? '' : ' --tx ' + hash));
}

let mode = 'contract';
let request = 0;
let shareURL;
let publicHash;
let receiptSelected = false;

function updateInputs() {
  const target = el('target').value;
  const time = Date.parse(target + 'Z');
  put('targetHint', time <= Date.now() ? 'Choose a future time for a forecast'
    : target === suggestedTarget ? 'One week from opening' : 'When you need access');
  for (const button of examples) {
    button.setAttribute('aria-pressed', button.dataset.id === el('contractId').value.trim());
  }
  el('publicTx').setAttribute('aria-pressed', mode !== 'receipt' && el('hash').value.trim() === publicHash);
  el('receipt').setAttribute('aria-pressed', mode === 'receipt');
}

// An in-flight read belongs to the previous inputs, even if the next one has not started yet.
function reset() {
  request++;
  el('notice').hidden = el('report').hidden = el('shareFallback').hidden = true;
  el('refresh').disabled = false;
  el('refresh').querySelector('svg').toggleAttribute('hidden', true);
  put('copy', 'Copy');
  put('link', 'Copy check link');
  put('checked', '');
  el('refresh').querySelector('span').textContent =
    mode === 'contract' ? 'Check contract' : mode === 'receipt' ? 'Check receipt' : 'Check transaction';
  if (el('download').href) {
    URL.revokeObjectURL(el('download').href);
    el('download').removeAttribute('href');
  }
  updateInputs();
}

function notice(text, error = false) {
  put('notice', text);
  el('notice').toggleAttribute('data-error', error);
  el('notice').hidden = false;
}

function show(report) {
  el('findings').replaceChildren();
  el('values').replaceChildren();
  el('identifiers').open = false;
  const contract = mode === 'contract';
  el('exitHint').hidden = !contract;
  if (contract) {
    showContract(report);
  } else {
    el('hash').value = report.hash;
    showHistory(report);
  }
  updateInputs();
  const fragment = contract ? new URLSearchParams({ contract: report.contractId, target: report.targetISO })
    : report.proof ? 'receipt' : new URLSearchParams({ tx: report.hash });
  shareURL = new URL('#' + fragment, location.href).href;
  if (location.hash) history.replaceState(null, '', shareURL);
  put('checked', 'Checked ' + date(report.checkedAt));
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  el('download').href = URL.createObjectURL(blob);
  el('download').download = (report.kind ?? 'contract') + '-' + report.checkedAt.replaceAll(':', '-') + '.json';
  el('notice').hidden = true;
  el('report').hidden = false;
  el('refresh').querySelector('svg').toggleAttribute('hidden', false);
  el('refresh').querySelector('span').textContent = 'Recheck';
}

async function readReceipt() {
  const res = await fetch('./proof.json', {
    cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000)
  });
  if (res.status === 204 || res.status === 404) return null;
  if (!res.ok) throw new Error('Could not read the OrbitProof receipt. Check proof.json and retry.');
  return res.text();
}

// Discover the optional local file without looking up a second transaction.
async function offerReceipt(run) {
  el('receipt').hidden = true;
  try {
    const text = await readReceipt();
    if (text === null || run !== request) return;
    parseProof(text);
    el('receipt').hidden = false;
  } catch {
    // A missing or invalid receipt must leave the public observation intact.
    // Explicit #receipt links still report read and validation errors.
  }
}

async function check(useExample = false) {
  reset();
  const run = request;
  if (mode === 'history') offerReceipt(run);
  el('refresh').disabled = true;
  el('refresh').querySelector('span').textContent = 'Checking…';
  notice(mode === 'contract' ? 'Checking the instance, code and ledger close times…'
    : mode === 'receipt' ? 'Checking the OrbitProof receipt…' : 'Comparing Horizon and Testnet RPC…');
  try {
    let report;
    if (mode === 'contract') {
      report = await inspectContract(el('contractId').value, el('target').value + 'Z');
    } else if (mode === 'receipt') {
      const text = await readReceipt();
      if (run !== request) return;
      report = text === null ? null : await verify(text);
      if (run === request) el('receipt').hidden = !report;
    } else if (useExample) {
      report = await inspectPublic();
      publicHash = report.hash;
    } else {
      report = await inspectTransaction(el('hash').value);
    }
    if (run !== request) return;
    if (report) show(report);
    else {
      select('history');
      reset();
      notice('This site did not return a receipt. You can still check a public transaction.');
    }
  } catch (error) {
    if (run !== request) return;
    reset();
    notice(error.message, true);
  } finally {
    if (run === request) el('refresh').disabled = false;
  }
}

function select(next) {
  mode = next;
  const contract = mode === 'contract';
  if (!contract) receiptSelected = mode === 'receipt';
  el('contractMode').setAttribute('aria-pressed', contract);
  el('historyMode').setAttribute('aria-pressed', !contract);
  el('contractFields').hidden = el('timeField').hidden = el('target').disabled = !contract;
  el('historyFields').hidden = contract;
  put('headline', contract ? 'Will your contract stay live?'
    : receiptSelected ? 'Which revision was recorded?' : 'Can you still find a transaction?');
  put('intro', contract ? contractIntro : receiptSelected
    ? 'Compare the Git commit in the OrbitProof receipt with a Testnet write. This check cannot verify a deployment.'
    : 'Paste a Testnet hash to compare Horizon with the history this RPC node still keeps.');
  put('method', contract ? 'How the estimate works' : receiptSelected ? 'How the receipt is checked' : 'How history is checked');
  const files = REPOSITORY + '/blob/main/';
  el('method').href = files + (contract ? 'CONTRACT.md'
    : receiptSelected ? 'README.md#how-the-receipt-is-checked' : 'TRANSACTION.md');
  el('source').href = files + (contract ? 'contract.mjs' : 'verify.mjs');
}

function openLink() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  if (fragment.has('receipt')) {
    select('receipt');
    el('hash').value = '';
  } else if (fragment.has('tx')) {
    select('history');
    el('hash').value = fragment.get('tx');
  } else {
    select('contract');
    el('contractId').value = fragment.get('contract') ?? examples[0].dataset.id;
    suggestedTarget = weekAhead();
    const target = fragment.get('target') ?? suggestedTarget + 'Z';
    // datetime-local has no timezone. Only accept UTC in a shared link.
    el('target').value = target.endsWith('Z') ? target.slice(0, -1) : '';
    if (!el('target').value) {
      reset();
      notice('Choose a date and time in UTC. Shared targets must end in Z.', true);
      return;
    }
  }
  check();
}

window.addEventListener('hashchange', openLink);
el('nextWeek').onclick = () => {
  // Open a fresh check and leave the original shared target in browser history.
  location.hash = new URLSearchParams({ contract: el('contractId').value.trim() });
};
el('contractMode').onclick = () => { select('contract'); check(); };
el('historyMode').onclick = () => {
  select(receiptSelected ? 'receipt' : 'history');
  check(!receiptSelected && !el('hash').value);
};
for (const button of examples) {
  button.onclick = () => {
    el('contractId').value = button.dataset.id;
    check();
  };
}
el('contractId').addEventListener('focus', event => {
  if (exampleFor(event.target.value)) event.target.select();
});
el('hash').addEventListener('focus', event => {
  if (event.target.value === publicHash) event.target.select();
});
el('publicTx').onclick = () => {
  select('history');
  el('hash').value = '';
  check(true);
};
el('receipt').onclick = () => {
  select('receipt');
  check();
};
el('lookup').addEventListener('input', () => {
  if (mode === 'receipt') select('history');
  reset();
});
el('lookup').addEventListener('submit', event => {
  event.preventDefault();
  check();
});
el('lookup').addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.tagName === 'TEXTAREA' && !event.isComposing) {
    event.preventDefault();
    el('lookup').requestSubmit();
  }
});

async function copy(button, text, fallback) {
  const run = request;
  const label = button === 'copy' ? 'Copy' : 'Copy check link';
  try {
    await navigator.clipboard.writeText(text);
    if (run !== request) return;
    put(button, 'Copied');
  } catch {
    if (run !== request) return;
    if (button === 'link') {
      put(fallback, text);
      el(fallback).hidden = false;
    }
    const range = document.createRange();
    range.selectNodeContents(el(fallback));
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    put(button, 'Selected');
  }
  setTimeout(() => { if (run === request) put(button, label); }, 2000);
}

el('link').onclick = () => copy('link', shareURL, 'shareFallback');
el('copy').onclick = () => copy('copy', el('command').textContent, 'command');
el('contractId').value = examples[0].dataset.id;
el('target').value = suggestedTarget;
openLink();
