import { linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { setTimeout as wait } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { Account, BASE_FEE, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk/base';
import {
  HORIZON, FRIENDBOT, KEY, Stop, requireThat, commitId, hashId, publicId,
  receipt, testnet, accountAt, publication, digest, inspect, confirm
} from './read.mjs';

const usage = `node issue.mjs health [ManageData-tx-hash]
node issue.mjs status [public-commit]
node issue.mjs create public-commit
node issue.mjs send public-commit --approve-testnet
node issue.mjs resume`;
const path = name => new URL(name, import.meta.url);
const run = path('.runs');
const output = path('proof.json');
const stages = ['intent.json', 'account.json', 'posting.json', 'confirmed.json'];
const file = name => path('.runs/' + name);
const stat = url => lstatSync(url, { throwIfNoEntry: false });
const print = value => console.log(JSON.stringify(value, null, 2));

function read(url) {
  const s = stat(url);
  if (!s) return;
  requireThat(s.isFile() && s.size <= 4096, 'Unexpected record file.');
  return JSON.parse(readFileSync(url, 'utf8'));
}

function save(name, data) {
  // Exclusive, flushed writes are the inter-process gates before each change.
  // Partial or unrecognized files block subsequent attempts.
  writeFileSync(file(name), JSON.stringify(data, null, 2) + '\n',
    { flag: 'wx', flush: true, mode: 0o600 });
}

function localState() {
  const dir = stat(run);
  if (dir) {
    requireThat(dir.isDirectory(), 'Unexpected run path.');
    const files = readdirSync(run);
    requireThat(files.length && files.every(f => stages.includes(f)), 'Unknown or interrupted run.');
  }
  const [intent, reserved, posting, confirmed] = stages.map(name => read(file(name)));
  const present = x => x !== undefined;
  const valid = (x, key, check) => !present(x) || (x && Object.keys(x).length === 1 && check(x[key]));
  requireThat(valid(intent, 'value', commitId) && valid(reserved, 'account', publicId) &&
    valid(posting, 'txHash', hashId) && (!reserved || intent) && (!posting || reserved),
    'Incomplete local records. Keep the run and investigate.');
  const proofs = [confirmed, read(output), read(path('../../proof.json'))].filter(present).map(receipt);
  const proof = proofs[0];
  requireThat(proofs.every(p => isDeepStrictEqual(p, proof)) &&
    (!proof || ((!intent || intent.value === proof.value) && (!reserved || reserved.account === proof.account) &&
      (!posting || posting.txHash === proof.txHash))), 'Conflicting local records. Issuance blocked.');
  return proof ?? { value: intent?.value, account: reserved?.account, txHash: posting?.txHash };
}

function exportProof(proof) {
  if (!stat(run)) mkdirSync(run, { mode: 0o700 });
  const confirmed = file('confirmed.json');
  if (!stat(confirmed)) save('confirmed.json', proof);
  requireThat(isDeepStrictEqual(read(confirmed), proof), 'Existing confirmation differs.');
  // An exclusive hard link exposes a complete receipt or nothing. Never replace a file.
  if (!stat(output)) linkSync(confirmed, output);
  requireThat(isDeepStrictEqual(read(output), proof), 'Existing output differs.');
}

// One HTTPS request, no redirects, shared connection, retry or response logging.
// A fresh Horizon GET decides the outcome even if the response is lost.
function changeOnce(url, body) {
  return new Promise(resolve => {
    const req = request(url, {
      agent: false, method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(30000),
      headers: body ? { 'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(body) } : {}
    }, res => {
      res.on('error', () => resolve('unknown'));
      res.resume();
      resolve(res.statusCode);
    });
    req.once('error', () => resolve('unknown'));
    req.end(body);
  });
}

async function send(value) {
  const key = Keypair.random();
  const account = key.publicKey();
  save('account.json', { account });
  print({ stage: 'requesting-test-account', account, value });
  const funding = await changeOnce(FRIENDBOT + '/?addr=' + account);
  let a;
  for (let i = 0; i < 5 && !a; i++) {
    if (i) await wait(2000);
    try { a = await accountAt(account); } catch (e) {
      if (!(e instanceof Stop) || i === 4) throw e;
    }
  }
  requireThat(a && !Object.hasOwn(a.data, KEY),
    'No fresh account confirmed (Friendbot response ' + funding + '). Check status. Do not send again.');
  const tx = new TransactionBuilder(new Account(account, a.sequence), {
    fee: BASE_FEE, networkPassphrase: Networks.TESTNET
  }).addOperation(Operation.manageData({ name: KEY, value })).setTimeout(120).build();
  const txHash = digest(tx);
  save('posting.json', { txHash });
  print({ stage: 'submitting-once', account, value, txHash });
  tx.sign(key);
  const response = await changeOnce(HORIZON + '/transactions', new URLSearchParams({ tx: tx.toXdr() }).toString());
  print({ stage: 'checking-ledger', response, txHash });
  return { account, value, txHash };
}

async function main([command, arg, consent, ...extra]) {
  if (!command || command === '--help') return console.log(usage);
  requireThat(!extra.length && (command === 'send'
    ? commitId(arg) && consent === '--approve-testnet'
    : consent === undefined && (
      (command === 'health' && (arg === undefined || hashId(arg))) ||
      (command === 'status' && (arg === undefined || commitId(arg))) ||
      (command === 'create' && commitId(arg)) || (command === 'resume' && arg === undefined)
    )), usage);

  const net = await testnet();
  if (command === 'health') {
    if (!arg) return print(net);
    const { txHash, ledger, sameSource, current } = await inspect(arg);
    return print({ ...net, publicManageData: { txHash, ledger, sameSource, current } });
  }
  const state = localState();
  if (state.account && !state.txHash) {
    const accountVisible = Boolean(await accountAt(state.account));
    print({ stage: 'account-reserved', ...state, accountVisible });
    throw new Stop('No submission hash. Keep the run. The original process alone can proceed.');
  }

  // Query known hashes even if GitHub is temporarily unavailable.
  if (state.txHash) print({ stage: 'checking-ledger', txHash: state.txHash });
  let proof = state.txHash ? await confirm(state) : undefined;
  const { head, proof: published } = await publication(state.value ?? arg);
  if (published) {
    proof ??= await confirm(published);
    requireThat(isDeepStrictEqual(proof, published) && (!state.value || state.value === published.value),
      'Published proof conflicts with this run.');
  }
  if (proof) {
    if (command === 'resume') exportProof(proof);
    print({ stage: 'confirmed', proof });
    requireThat(!arg || arg === proof.value, 'Existing proof identifies a different commit.');
    requireThat(command === 'status' || command === 'resume', 'Record exists. No new run or submission.');
    return;
  }

  requireThat(!arg || !state.value || arg === state.value, 'Different intent already recorded.');
  if (command === 'status') {
    return print({ ...net, head, stage: state.value ? 'created' : 'no-local-run', value: state.value ?? arg });
  }
  if (command === 'create') {
    requireThat(!state.value, 'Intent already exists. Check status.');
    mkdirSync(run, { mode: 0o700 });
    save('intent.json', { value: arg });
    return print({ stage: 'created', value: arg, head });
  }

  requireThat(command === 'send' && state.value === arg && consent === '--approve-testnet',
    'No matching intent for send or hash to resume. Check status.');
  const latest = await testnet();
  requireThat(Math.abs(Date.parse(latest.closedAt) - Date.now()) < 60000, 'Check clock and Testnet freshness.');
  requireThat(isDeepStrictEqual(state, localState()), 'Local run changed. Check status.');
  const pending = await send(arg);
  proof = await confirm(pending);
  exportProof(proof);
  print({ stage: 'confirmed', proof });
}

try {
  await main(process.argv.slice(2));
} catch (e) {
  // No raw SDK, network or filesystem exceptions, arguments, response bodies or envelopes.
  console.error(e instanceof Stop ? e.message : 'Stopped. Check dependencies and preserve all local records.');
  console.error('Use status for diagnosis. After a possible submission, use resume only.');
  process.exitCode = 1;
}
