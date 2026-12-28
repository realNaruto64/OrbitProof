import { inspectContract } from './contract.mjs';

const args = process.argv.slice(2);
const review = args[0] === '--review';
if (review) args.shift();
if (args.length !== 2) {
  console.error('Usage: node contract-check.mjs [--review] CONTRACT_ID TARGET_ISO\nUse Z or a UTC offset. A forecast requires a future time. See CONTRACT.md.');
  process.exitCode = 1;
} else {
  try {
    const report = await inspectContract(...args);
    console.log(JSON.stringify(report, null, 2));
    const status = review ? report.reviewStatus : report.status;
    process.exitCode = { 'likely-live': 0, 'target-passed': 1, 'at-risk': 2, expired: 2, uncertain: 3, unknown: 3 }[status];
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
