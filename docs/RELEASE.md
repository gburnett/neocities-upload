Releasing
=========
Releases are staged on npm by GitHub Actions
([`release.yml`](../.github/workflows/release.yml)) using npm trusted publishing,
so no npm token is needed. Nothing goes live until it is approved with npm 2FA.
Versions follow [semver](https://semver.org).

1. In a pull request, bump the version: `npm version <major|minor|patch> --no-git-tag-version`.
2. After it merges, create a GitHub Release from `master` with the tag `v<version>`
   (for example `v1.0.0`), and generate the release notes.
3. Approve the `npm` environment deployment on GitHub. The workflow runs lint and
   tests, checks the tag matches `package.json`, and stages the package on npm.
4. Find the staged version with `npm stage list neocities-upload`. Optionally
   inspect it with `npm stage download <stage-id>`.
5. Publish it with `npm stage approve <stage-id>`, or discard it with
   `npm stage reject <stage-id>`.

The release notes are the changelog.
