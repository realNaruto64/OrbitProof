import assert from 'node:assert/strict';
import { createHash, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseProof } from './verify.mjs';

// One public Testnet envelope, identical in Horizon, RPC and history checkpoint 6482367.
const xdr = 'AAAAAgAAAACfDUy9mRpw48W7m7d+S6yXS42yKSI32vzJoTZfsXJuDgAAAGQAYumuAAAAAQAAAAEAAAAAAAAAAAAAAABrMfLLAAAAAAAAAAEAAAAAAAAACgAAAA1vcmJpdHByb29mLnYxAAAAAAAAAQAAAChkNzA0ZTBhN2VmYmEwMTY3OTM1ODY5NWZlMmY0MWRmYTQ5Y2QzM2FjAAAAAAAAAAGxcm4OAAAAQC7QcBqClW8WfnaFTau8Bj/XtEYGcBn1/f7m23PjR9GrsV9rkTfcoAxkUzR+hiJwsqT4dROirw7GKfsMwyyvdA4=';
const limits = 'This offline check cannot prove ledger inclusion, transaction success, signing or execution time, authorship, copyright ownership or deployment.';
const sha256 = bytes => createHash('sha256').update(bytes).digest();

try {
  assert(process.argv.length === 2, 'Usage: node check-offline.mjs');
  const proof = parseProof(readFileSync(new URL('proof.json', import.meta.url), 'utf8'));
  assert(proof.ledger === 6482351, 'Unexpected ledger claim in proof.json.');

  // Fixed XDR layout for this transaction only. The signature vector starts at byte 160.
  const e = Buffer.from(xdr, 'base64');
  const word = offset => e.readUInt32BE(offset);
  assert(e.length === 236 && e.toString('base64') === xdr, 'Invalid envelope encoding or length.');
  assert(word(0) === 2 && word(4) === 0 && word(52) === 1 && word(72) === 0 &&
    word(156) === 0, 'Expected a v1 transaction with an Ed25519 source, time bounds and no memo or extensions.');
  assert(word(76) === 1 && word(80) === 0 && word(84) === 10 && word(88) === 13 &&
    e.readUIntBE(105, 3) === 0 && word(108) === 1 && word(112) === 40,
    'Expected one manage_data write by the transaction source.');
  const key = e.toString('latin1', 92, 105);
  const value = e.toString('latin1', 116, 156);
  assert(key === proof.key && value === proof.value, 'Signed key or revision differs from proof.json.');

  // Pin the full G-address including its checksum. Its middle 32 bytes are the public key.
  assert(proof.account === 'GCPQ2TF5TENHBY6FXON3O7SLVSLUXDNSFERDPWX4ZGQTMX5ROJXA4GYI', 'Unexpected receipt account.');
  const base32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...proof.account].map(c => base32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const source = Buffer.from(bits.slice(8, 264).match(/.{8}/g).map(byte => parseInt(byte, 2)));
  assert(source.equals(e.subarray(8, 40)), 'Transaction source differs from proof.json.');
  assert(word(160) === 1 && word(164) === word(36) && word(168) === 64, 'Expected one signature with the source hint.');

  const networkId = sha256('Test SDF Network ; September 2015');
  const digest = sha256(Buffer.concat([networkId, e.subarray(0, 160)]));
  const txHash = digest.toString('hex');
  assert(txHash === proof.txHash, 'Testnet transaction hash differs from proof.json.');
  const spki = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), source]);
  assert(verify(null, digest, { key: spki, format: 'der', type: 'spki' }, e.subarray(172)), 'Invalid Ed25519 signature.');

  console.log(JSON.stringify({
    network: proof.network, txHash, signature: 'valid', signedFieldsMatch: true, account: proof.account,
    operation: { type: 'manage_data', key, value }, limits
  }, null, 2));
} catch (err) {
  console.error('Offline check failed.', err.message, limits);
  process.exitCode = 1;
}
