const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { badgeUrl, readLinePct, updateReadme } = require('../coverage-badges');

const README = [
  '# Youtarr',
  '',
  '![Backend Coverage](https://img.shields.io/badge/Backend_Coverage-92%25-brightgreen)',
  '![Frontend Coverage](https://img.shields.io/badge/Frontend_Coverage-93%25-brightgreen)',
  '![CI Status](https://github.com/DialmasterOrg/Youtarr/workflows/CI%20-%20Lint%20and%20Test/badge.svg)',
  '',
  'Intro text.',
  ''
].join('\n');

function writeSummary(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-badges-'));
  const file = path.join(dir, 'coverage-summary.json');
  fs.writeFileSync(file, content);
  return file;
}

test('badge colour follows the coverage thresholds', () => {
  const colour = (pct) => badgeUrl('Backend_Coverage', pct).split('-').pop();
  assert.equal(colour(80), 'brightgreen');
  assert.equal(colour(79.99), 'yellow');
  assert.equal(colour(70), 'yellow');
  assert.equal(colour(69.99), 'orange');
  assert.equal(colour(50), 'orange');
  assert.equal(colour(49.99), 'red');
});

test('badge shows the rounded percentage', () => {
  assert.equal(
    badgeUrl('Frontend_Coverage', 92.56),
    'https://img.shields.io/badge/Frontend_Coverage-93%25-brightgreen'
  );
});

test('reads the total line coverage from a summary file', () => {
  const file = writeSummary(JSON.stringify({ total: { lines: { pct: 91.42 } } }));
  assert.equal(readLinePct(file), 91.42);
});

test('returns null for a missing, malformed or out-of-range summary', () => {
  assert.equal(readLinePct(path.join(os.tmpdir(), 'coverage-badges-missing', 'none.json')), null);
  assert.equal(readLinePct(writeSummary('not json')), null);
  assert.equal(readLinePct(writeSummary(JSON.stringify({ total: {} }))), null);
  assert.equal(readLinePct(writeSummary(JSON.stringify({ total: { lines: { pct: 'Unknown' } } }))), null);
  assert.equal(readLinePct(writeSummary(JSON.stringify({ total: { lines: { pct: 140 } } }))), null);
});

test('rewrites both badge lines and leaves the rest of the README alone', () => {
  const updated = updateReadme(README, { backend: 88.2, frontend: 74.9 });
  assert.equal(
    updated,
    README
      .replace('Backend_Coverage-92%25-brightgreen', 'Backend_Coverage-88%25-brightgreen')
      .replace('Frontend_Coverage-93%25-brightgreen', 'Frontend_Coverage-75%25-yellow')
  );
});

test('leaves a badge untouched when its coverage is unavailable', () => {
  const updated = updateReadme(README, { backend: null, frontend: 60 });
  assert.ok(updated.includes('Backend_Coverage-92%25-brightgreen'));
  assert.ok(updated.includes('Frontend_Coverage-60%25-orange'));
});

test('returns the README unchanged when the numbers have not moved', () => {
  assert.equal(updateReadme(README, { backend: 92.3, frontend: 92.6 }), README);
});
