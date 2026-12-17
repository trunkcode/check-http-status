'use strict';

// Checks the reports a CI example saved for the test site.
// node scripts/ci-examples/check.js <junit.xml> [<other report>...]
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const [junit, ...others] = process.argv.slice(2);

for (const file of [junit, ...others]) {
  assert.ok(fs.existsSync(file), `${file} is missing`);
  assert.ok(fs.statSync(file).size > 0, `${file} is empty`);
}

const xml = fs.readFileSync(junit, 'utf8');
assert.match(xml, /<testsuites name="check-http-status" tests="5" failures="2"/, 'JUnit counts: 5 URLs, 2 broken');
assert.match(xml, /name="[^"]+\/gone"[^>]*>\s*<failure message="404/, '/gone fails with 404');
assert.match(xml, /name="[^"]+\/error"[^>]*>\s*<failure message="500/, '/error fails with 500');

for (const file of others) {
  if (/code-?quality/i.test(path.basename(file))) {
    const issues = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepStrictEqual(issues.map((issue) => issue.description.replace(/https?:\/\/[^/ ]+/g, '')).sort(), [
      'Broken link (404 Not Found): /gone on / ("Gone")',
      'Broken link (500 Internal Server Error): /error on / ("Error")'
    ]);
  }
}

console.log(`Reports OK: ${[junit, ...others].join(', ')}`);
