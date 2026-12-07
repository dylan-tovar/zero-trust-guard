# Releasing

`@dylantovar/zero-trust-guard` and `@dylantovar/zero-trust-guard-cli` share a version and are published by `.github/workflows/release.yml` when a `v<version>` tag is pushed.

## Once, before the first automated release

npm can only trust a workflow for a package that already exists, so the first publication is manual.

1. `pnpm install && pnpm build && node scripts/check-packages.mjs /tmp/ztg-release`
2. `npm login`, then, **from outside the repository**:
   `npm publish /tmp/ztg-release/dylantovar-zero-trust-guard-0.1.0.tgz --access public`
   `npm publish /tmp/ztg-release/dylantovar-zero-trust-guard-cli-0.1.0.tgz --access public`
3. On npmjs.com, in each package's settings, add a trusted publisher: GitHub Actions, repository `dylan-tovar/zero-trust-guard`, workflow `release.yml`, environment `npm`.
4. On GitHub, create the environment `npm` with yourself as required reviewer.

## Every release

1. Raise `version` in both `package.json` files and merge it to `main`.
2. `git tag v<version> && git push origin v<version>`
3. Approve the `publish` job when CI finishes.
