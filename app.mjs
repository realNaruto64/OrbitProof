import { inspectPublic, verify } from './verify.mjs';

const el = id => document.getElementById(id);
const put = (id, value) => { el(id).textContent = value; };
const count = n => n.toLocaleString('en-US');
const date = value => value ? new Date(value).toLocaleString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  second: '2-digit', timeZone: 'UTC'
}) + ' UTC' : 'Time unavailable';

const relation = {
  before: 'Outside RPC history', inside: 'Inside RPC history',
  after: 'Ahead of this RPC node', unknown: 'History range unconfirmed'
};

function summary({ proof, horizonResult: result, state, window, rpcTx }) {
  const history = relation[window.position ?? 'unknown'];
  const current = {
    same: proof ? 'The current value matches the receipt.' : 'The account still holds the same value.',
    different: proof ? 'The current value differs from the receipt.' : 'The account now holds a different value.',
    missing: 'The key is absent from the account.'
  }[state.current] ?? 'Current account data is unconfirmed.';
  if (result === 'unknown') return ['Write unconfirmed', 'Horizon could not confirm the original write. ' + current];
  if (result === 'mismatch') return ['Record mismatch', 'The transaction or operation fails the checks below. ' + current];
  if (rpcTx.status === 'FAILED' || rpcTx.ledgerMatches === false) {
    return ['Sources disagree', 'RPC and Horizon disagree on this transaction. Review both responses.'];
  }
  if (!proof) return [history, 'Horizon records a successful write. ' + current];
  const headline = state.current === 'same' ? 'Write and value match' : 'Original write matches';
  return [headline, history + '. ' + current];
}

function drawRange({ tx, proof, window: w }) {
  const ledger = tx.hashMatches ? tx.ledger : proof?.ledger;
  const label = tx.hashMatches ? 'Ledger ' : 'Claimed ledger ';
  put('ledger', ledger ? label + count(ledger) : 'Ledger unavailable');
  put('included', tx.hashMatches ? date(tx.createdAt) : 'Inclusion time unconfirmed');
  el('range').hidden = Boolean(w.error);
  put('position', w.error ?? relation[w.position]);
  const offScale = w.position === 'before' || w.position === 'after';
  put('span', w.error ? 'RPC getHealth' : count(w.retained) + ' ledgers in RPC history' +
    (offScale ? ' (dot off scale)' : ''));
  if (w.error) return;
  put('old', count(w.oldestLedger));
  put('latest', count(w.latestLedger));
  put('oldDate', date(w.oldestClose));
  put('latestDate', date(w.latestClose));
  el('range').dataset.position = w.position;
  el('pin').hidden = !ledger;
  if (w.position === 'inside') {
    const fraction = (ledger - w.oldestLedger) / Math.max(1, w.latestLedger - w.oldestLedger);
    el('pin').style.left = fraction * 100 + '%';
    put('position', count(ledger - w.oldestLedger) + ' ledgers from oldest');
  } else {
    el('pin').style.removeProperty('left');
    if (w.position === 'before') put('position', count(w.oldestLedger - ledger) + ' ledgers before oldest');
    if (w.position === 'after') put('position', count(ledger - w.latestLedger) + ' ledgers after latest');
  }
}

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

function findings({ proof, sources, tx, op, state, window: w, rpcTx, horizonResult: result }) {
  el('findings').replaceChildren();
  const mismatches = [
    [tx.hashMatches, 'transaction hash'], [tx.successful, 'transaction success'],
    [tx.ledgerMatches, 'ledger'], [tx.error ? null : tx.operationCount === 1, 'operation count'],
    [op.single, 'single operation'], [op.hashMatches, 'operation hash'],
    [op.successful, 'operation success'], [op.dataWrite, 'manage_data write'],
    [op.accountMatches, 'source account'], [op.keyMatches, 'key'], [op.valueMatches, 'value']
  ].filter(([ok]) => ok === false).map(([, name]) => name);
  const description = {
    public: 'One manage_data operation in this third-party transaction.',
    match: 'One manage_data write matches the account, key, commit and ledger.',
    mismatch: 'Check ' + mismatches.join(', ') + '.',
    unknown: (tx.error ?? op.error) + '. History could not be verified.'
  }[result];
  finding('Horizon write', {
    match: 'Matches', public: 'Succeeded', mismatch: 'Mismatch', unknown: 'Unconfirmed'
  }[result], description, { Transaction: sources.transaction, Operations: sources.operations });

  const missing = rpcTx.predatesLookup
    ? 'This ledger also predates the history returned by getTransaction.'
    : 'getTransaction found no entry. This alone cannot disprove a write.';
  const rpcDetail = rpcTx.error ?? (rpcTx.status === 'NOT_FOUND'
    ? missing
    : 'getTransaction returned ledger ' + count(rpcTx.ledger) + '.');
  finding('RPC lookup', rpcTx.status ?? 'Unavailable', rpcDetail);
  finding('Account now', {
    same: 'Same value', different: 'Different value', missing: 'Key absent'
  }[state.current] ?? 'Unconfirmed', state.error ?? (proof
    ? 'Compared with the commit in proof.json.'
    : 'Compared with the value in the public operation.'), { Account: sources.account });
  if (w.status !== 'healthy') finding('RPC health', w.status ?? 'Unavailable', w.error ?? 'Recheck when the node recovers.');
}

function field(key, value) {
  el('values').append(element('dt', key), element('dd', value));
}

function show(report) {
  const { hash, proof, checkedAt } = report;
  const [title, detail] = summary(report);
  put('headline', title);
  put('summary', detail);
  put('checked', 'Checked ' + date(checkedAt));
  drawRange(report);
  findings(report);
  el('values').replaceChildren();
  field('Transaction hash', hash);
  field('RPC endpoint', report.sources.rpc);
  if (report.window.observed) field('getHealth read', date(report.window.observed));
  if (proof) {
    field('Account', proof.account);
    field('Data key', proof.key);
    field('Claimed ledger', count(proof.ledger));
    field('Commit', proof.value);
    field('Repository', proof.repository);
  }
  put('scope', proof
    ? 'Compare the full commit ID with the public repository. Publication and authorship are unverified.'
    : 'This public transaction belongs to a third party. It cannot establish a claim for OrbitProof.');
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  el('download').href = URL.createObjectURL(blob);
  el('download').download = report.kind + '-' + checkedAt.replaceAll(':', '-') + '.json';
  el('download').hidden = false;
  el('report').hidden = false;
}

async function check() {
  const button = el('refresh');
  button.disabled = true;
  button.querySelector('span').textContent = 'Checking…';
  el('notice').hidden = el('report').hidden = el('download').hidden = true;
  if (el('download').href) URL.revokeObjectURL(el('download').href);
  put('checked', '');
  put('headline', 'Checking Testnet…');
  put('summary', 'Reading the local receipt and public Stellar records.');
  try {
    const res = await fetch('./proof.json', {
      cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000)
    });
    if (res.status === 204 || res.status === 404) {
      put('notice', 'OrbitProof is awaiting its Testnet write. The record below belongs to a third party.');
      el('notice').hidden = false;
      show(await inspectPublic());
    } else {
      if (!res.ok) throw new Error();
      show(await verify(await res.text()));
    }
  } catch {
    put('headline', 'Check incomplete');
    put('summary', 'Check proof.json and your connection, then try again or use the Node.js command below.');
  } finally {
    button.disabled = false;
    button.querySelector('span').textContent = 'Recheck';
  }
}

el('refresh').addEventListener('click', check);
el('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(el('command').textContent);
    put('copy', 'Copied');
  } catch {
    const range = document.createRange();
    range.selectNodeContents(el('command'));
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    put('copy', 'Selected');
  }
  setTimeout(() => put('copy', 'Copy'), 2000);
});

check();
