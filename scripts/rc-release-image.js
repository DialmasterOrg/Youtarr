const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const STABLE_RELEASE_TAG = /^v\d+\.\d+\.\d+$/;
const TREE_HASH = /^[0-9a-f]{40,64}$/;

// Returns the release tag whose source is identical to HEAD, or null. Any doubt
// (no tag, a failed or malformed lookup, a different tree) means "build an image".
function reusableReleaseTag(git) {
  let tag;
  let commitTree;
  let tagTree;
  try {
    tag = git(['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', 'HEAD']);
    if (!STABLE_RELEASE_TAG.test(tag)) return null;
    commitTree = git(['rev-parse', '--verify', 'HEAD^{tree}']);
    tagTree = git(['rev-parse', '--verify', `${tag}^{tree}`]);
  } catch {
    return null;
  }
  if (!TREE_HASH.test(commitTree) || !TREE_HASH.test(tagTree)) return null;
  return commitTree === tagTree ? tag : null;
}

if (require.main === module) {
  const git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const tag = reusableReleaseTag(git);
  console.log(tag ? `HEAD has the same source as release ${tag}.` : 'HEAD is not an existing release; an image will be built.');
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `release_tag=${tag || ''}\n`);
  }
}

module.exports = { reusableReleaseTag };
