import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { inspectPublic, inspectTransaction, verify } from './verify.mjs';

const root = new URL('./', import.meta.url);

function compareLocalCommit(sha) {
  // Never fetch objects, contact a remote or use a Git replacement object.
  const git = (...args) => spawnSync('git', ['--no-replace-objects', ...args], {
    cwd: root, encoding: 'utf8', timeout: 3000,
    env: { ...process.env, GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' }
  });
  const type = git('cat-file', '-t', sha);
  if (type.status !== 0) return 'unavailable';
  if (type.stdout.trim() !== 'commit') return 'not a commit';
  const ancestor = git('merge-base', '--is-ancestor', sha, 'HEAD');
  return ancestor.status === 0 ? 'commit in local HEAD history' : 'local commit, ancestry unconfirmed';
}

function status(report) {
  const { horizonResult, state, window, rpcTx } = report;
  if (horizonResult === 'mismatch' || horizonResult === 'failed' ||
      rpcTx.status === 'FAILED' || rpcTx.ledgerMatches === false) return 1;
  if (!report.proof && (rpcTx.hashMatches === false || report.op.hashMatches === false ||
      report.op.successful === false)) return 1;
  if (report.proof && (state.current === 'different' || state.current === 'missing')) return 1;
  const consistent = rpcTx.status === 'SUCCESS' ||
    (rpcTx.status === 'NOT_FOUND' && rpcTx.predatesLookup && window.position === 'before');
  if (window.status !== 'healthy' || !consistent) return 3;
  if (report.proof) return horizonResult === 'match' && state.current === 'same' ? 0 : 3;
  // Later changes to a public key do not undo a successful transaction.
  return horizonResult === 'public' && !state.error ? 0 : 3;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length) {
    if (args.length !== 2 || args[0] !== '--tx') {
      console.error('Usage: node check.mjs [--tx HASH]');
      return 1;
    }
    const report = await inspectTransaction(args[1]);
    console.log(JSON.stringify(report, null, 2));
    return status(report);
  }
  const text = await readFile(new URL('proof.json', root), 'utf8').catch(err => {
    if (err.code === 'ENOENT') return null;
    throw err;
  });
  if (text === null) {
    console.log(JSON.stringify({
      orbitProof: 'Awaiting a Testnet write. No proof.json supplied.',
      unrelatedPublicRecord: await inspectPublic()
    }, null, 2));
    return 2;
  }
  const report = await verify(text);
  report.localGit = compareLocalCommit(report.proof.value);
  report.publicRepository = 'Publication not checked';
  console.log(JSON.stringify(report, null, 2));
  return status(report);
}

try {
  process.exitCode = await main();
} catch (err) {
  console.error(process.argv.length > 2 ? err.message
    : 'Cannot read a valid proof.json. See the required format in README.md.');
  process.exitCode = 1;
}
