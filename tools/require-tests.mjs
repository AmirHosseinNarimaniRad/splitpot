#!/usr/bin/env node
// Fails when a `forge test --list --json` result contains no tests, so a test target can't pass
// by running nothing (forge itself exits 0 when no test matches).
// Usage: forge test --list --json --match-path 'test/fork/*' | node tools/require-tests.mjs <label>
const label = process.argv[2] ?? "tests";
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
  let listing;
  try {
    listing = JSON.parse(input);
  } catch {
    console.error(`✗ Couldn't read the forge test list for ${label}.`);
    process.exit(1);
  }
  let count = 0;
  for (const contracts of Object.values(listing)) {
    for (const tests of Object.values(contracts)) count += tests.length;
  }
  if (count === 0) {
    console.error(`✗ No ${label} found. Refusing to report success for zero tests.`);
    process.exit(1);
  }
  console.log(`✓ ${count} ${label} found.`);
});
