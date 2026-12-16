'use strict';

const crypto = require('crypto');
const fs = require('fs');
const { statusLabel } = require('./rows');

// The same categories `--fail` counts as broken.
const BROKEN_CATEGORIES = ['Not Found', 'Client Error', 'Server Error', 'Error'];
const SKIPPED_CATEGORIES = ['Blocked', 'Not checked'];

// Pages that link to a URL; redirects only when nothing links to it.
function linkedFrom(result) {
  const linked = result.foundOn.filter((source) => source.kind !== 'redirect');
  return linked.length ? linked : result.foundOn;
}

function linkText(source) {
  return source.anchors.find((text) => text && text[0] !== '(') || '';
}

function failureText(result) {
  const lines = [`${result.url}: ${statusLabel(result) || result.category}`];
  if (result.redirectTo) {
    lines.push(`Redirects to ${result.redirectTo}${result.finalUrl && result.finalUrl !== result.redirectTo ? ` ⇒ ${result.finalUrl}` : ''}`);
  }

  const sources = linkedFrom(result);
  if (sources.length) {
    lines.push('Found on:');
    sources.forEach((source) => {
      const text = linkText(source);
      lines.push(`  ${source.page}${text ? ` ("${text}")` : ''}`);
    });
  }

  return lines.join('\n');
}

// XML 1.0 can't hold most control characters, even escaped.
function xml(value) {
  return String(value === null || value === undefined ? '' : value)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function seconds(ms) {
  return ((ms || 0) / 1000).toFixed(3);
}

function testCase(result) {
  const attributes = `classname="${xml(`check-http-status.${result.type}`)}" name="${xml(result.url)}" time="${seconds(result.responseTime)}"`;

  if (BROKEN_CATEGORIES.includes(result.category)) {
    const message = statusLabel(result) || result.category;
    return `    <testcase ${attributes}>\n      <failure message="${xml(message)}" type="${xml(result.category)}">${xml(failureText(result))}</failure>\n    </testcase>`;
  } else if (SKIPPED_CATEGORIES.includes(result.category)) {
    return `    <testcase ${attributes}>\n      <skipped message="${xml(result.note || result.category)}"/>\n    </testcase>`;
  }

  return `    <testcase ${attributes}/>`;
}

function testSuite(name, results, timestamp) {
  const failures = results.filter((result) => BROKEN_CATEGORIES.includes(result.category)).length;
  const skipped = results.filter((result) => SKIPPED_CATEGORIES.includes(result.category)).length;
  const time = results.reduce((total, result) => total + (result.responseTime || 0), 0);
  const cases = results.map(testCase).join('\n');

  return `  <testsuite name="${xml(name)}" tests="${results.length}" failures="${failures}" errors="0" skipped="${skipped}" time="${seconds(time)}" timestamp="${timestamp}">` +
    (cases ? `\n${cases}\n  </testsuite>` : '\n  </testsuite>');
}

// JUnit XML: one test per URL. Broken links fail; blocked and unchecked URLs are skipped.
function renderJunit(report, options = {}) {
  const results = (options.skip200 ? report.results.filter((result) => result.category !== 'OK') : report.results)
    .slice()
    .sort((a, b) => a.url.localeCompare(b.url));
  const timestamp = new Date().toISOString().slice(0, 19);
  const suites = [
    ['Internal links', results.filter((result) => result.type !== 'external')],
    ['External links', results.filter((result) => result.type === 'external')]
  ].filter(([, list]) => list.length);

  const tests = results.length;
  const failures = results.filter((result) => BROKEN_CATEGORIES.includes(result.category)).length;
  const skipped = results.filter((result) => SKIPPED_CATEGORIES.includes(result.category)).length;
  const time = seconds(report.summary && report.summary.elapsed);

  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<testsuites name="check-http-status" tests="${tests}" failures="${failures}" errors="0" skipped="${skipped}" time="${time}">\n` +
    suites.map(([name, list]) => testSuite(name, list, timestamp)).join('\n') +
    (suites.length ? '\n' : '') +
    '</testsuites>\n';
}

function fingerprint(...parts) {
  return crypto.createHash('sha256').update(parts.join('\n')).digest('hex');
}

// GitLab Code Quality: one issue per broken link and page it was found on.
function renderCodeQuality(report) {
  const issues = [];
  const broken = report.results
    .filter((result) => BROKEN_CATEGORIES.includes(result.category))
    .sort((a, b) => a.url.localeCompare(b.url));

  for (const result of broken) {
    const status = statusLabel(result) || result.category;
    const severity = result.category === 'Not Found' || result.category === 'Client Error' ? 'major' : 'critical';
    const sources = linkedFrom(result);

    for (const source of sources.length ? sources : [null]) {
      const page = source ? source.page : result.url;
      const text = source ? linkText(source) : '';
      const where = source ? ` on ${source.page}${text ? ` ("${text}")` : ''}` : '';
      issues.push({
        'categories': ['Bug Risk'],
        'check_name': 'broken-link',
        'description': `Broken link (${status}): ${result.url}${where}`,
        'fingerprint': fingerprint(result.url, page),
        'location': { 'lines': { 'begin': 1 }, 'path': page },
        'severity': severity,
        'type': 'issue'
      });
    }
  }

  return JSON.stringify(issues, null, 2) + '\n';
}

async function writeJunit(report, file, options = {}) {
  await fs.promises.writeFile(file, renderJunit(report, options));
}

async function writeCodeQuality(report, file) {
  await fs.promises.writeFile(file, renderCodeQuality(report));
}

module.exports = {
  BROKEN_CATEGORIES,
  renderCodeQuality,
  renderJunit,
  writeCodeQuality,
  writeJunit
};
