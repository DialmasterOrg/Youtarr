const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { reusableReleaseTag } = require('../rc-release-image');

const TREE_A = 'a'.repeat(40);
const TREE_B = 'b'.repeat(40);

// Answers git by subcommand: a string is returned, an Error is thrown.
function fakeGit({ describe = 'v1.98.0', commitTree = TREE_A, tagTree = TREE_A } = {}) {
  return (args) => {
    let answer = tagTree;
    if (args[0] === 'describe') answer = describe;
    else if (args.at(-1) === 'HEAD^{tree}') answer = commitTree;
    if (answer instanceof Error) throw answer;
    return answer;
  };
}

test('reuses the release when the commit has the same tree as its nearest release tag', () => {
  assert.equal(reusableReleaseTag(fakeGit()), 'v1.98.0');
});

test('builds when the commit differs from the release', () => {
  assert.equal(reusableReleaseTag(fakeGit({ commitTree: TREE_B })), null);
});

test('builds when no release tag is reachable', () => {
  assert.equal(reusableReleaseTag(fakeGit({ describe: new Error('fatal: No names found') })), null);
});

test('builds when a tree lookup fails', () => {
  assert.equal(reusableReleaseTag(fakeGit({ commitTree: new Error('lookup failed') })), null);
  assert.equal(reusableReleaseTag(fakeGit({ tagTree: new Error('lookup failed') })), null);
});

test('builds when both tree lookups come back empty or with the same non-hash text', () => {
  assert.equal(reusableReleaseTag(fakeGit({ commitTree: '', tagTree: '' })), null);
  assert.equal(reusableReleaseTag(fakeGit({ commitTree: 'rate limited', tagTree: 'rate limited' })), null);
});

test('builds when the nearest tag is not a stable release tag', () => {
  for (const describe of ['vv1.83.1', 'v1.98.0-abc1234', 'dev-rc.1234567', '']) {
    assert.equal(reusableReleaseTag(fakeGit({ describe })), null);
  }
});

test('recognises a merge-back commit in a real repository', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-release-image-'));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
  const repoGit = (args) => git(...args);

  git('init', '--quiet');
  fs.writeFileSync(path.join(repo, 'package.json'), '{"version":"1.98.0"}\n');
  git('add', '.');
  git('commit', '--quiet', '--no-verify', '-m', 'chore(release): v1.98.0');
  assert.equal(reusableReleaseTag(repoGit), null, 'no release tag yet');

  git('tag', 'v1.98.0');
  git('commit', '--quiet', '--no-verify', '--allow-empty', '-m', 'Merge pull request #1 from main');
  assert.equal(reusableReleaseTag(repoGit), 'v1.98.0', 'same tree as the release');

  fs.writeFileSync(path.join(repo, 'feature.txt'), 'new work\n');
  git('add', '.');
  git('commit', '--quiet', '--no-verify', '-m', 'feat: new work');
  assert.equal(reusableReleaseTag(repoGit), null, 'dev has moved on');
});
