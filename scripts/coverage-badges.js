const fs = require('node:fs');

const BADGES = [
  { key: 'backend', alt: 'Backend Coverage', label: 'Backend_Coverage' },
  { key: 'frontend', alt: 'Frontend Coverage', label: 'Frontend_Coverage' }
];

// Highest threshold first: the first one the coverage reaches wins.
const COLOUR_THRESHOLDS = [
  [80, 'brightgreen'],
  [70, 'yellow'],
  [50, 'orange']
];
const LOWEST_COLOUR = 'red';

function badgeUrl(label, pct) {
  const match = COLOUR_THRESHOLDS.find(([minimum]) => pct >= minimum);
  const colour = match ? match[1] : LOWEST_COLOUR;
  return `https://img.shields.io/badge/${label}-${Math.round(pct)}%25-${colour}`;
}

// The summary comes from a CI artifact, so anything but a plain percentage is ignored.
function readLinePct(summaryPath) {
  try {
    const pct = JSON.parse(fs.readFileSync(summaryPath, 'utf8')).total.lines.pct;
    return typeof pct === 'number' && pct >= 0 && pct <= 100 ? pct : null;
  } catch {
    return null;
  }
}

function updateReadme(readme, coverage) {
  return BADGES.reduce((text, { key, alt, label }) => {
    const pct = coverage[key];
    if (pct === null || pct === undefined) return text;
    const line = new RegExp(`^!\\[${alt}\\]\\(.*\\)$`, 'm');
    return text.replace(line, `![${alt}](${badgeUrl(label, pct)})`);
  }, readme);
}

if (require.main === module) {
  const [backendSummary, frontendSummary, readmePath = 'README.md'] = process.argv.slice(2);
  if (!backendSummary || !frontendSummary) {
    throw new Error('Usage: node scripts/coverage-badges.js <backend-summary.json> <frontend-summary.json> [README.md]');
  }
  const coverage = { backend: readLinePct(backendSummary), frontend: readLinePct(frontendSummary) };
  for (const { key, alt } of BADGES) {
    console.log(`${alt}: ${coverage[key] === null ? 'not available, badge left unchanged' : `${coverage[key]}%`}`);
  }
  const readme = fs.readFileSync(readmePath, 'utf8');
  const updated = updateReadme(readme, coverage);
  if (updated !== readme) {
    fs.writeFileSync(readmePath, updated);
  }
}

module.exports = { badgeUrl, readLinePct, updateReadme };
