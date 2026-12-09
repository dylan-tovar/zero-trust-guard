# Releasing

`@dylantovar/zero-trust-guard` and `@dylantovar/zero-trust-guard-cli` share a version and are published by `.github/workflows/release.yml` when a `v<version>` tag is pushed.

## Once, before the first automated release

npm can only trust a workflow for a package that already exists, so the first publication is manual.

1. `pnpm install && pnpm build && node scripts/check-packages.mjs /tmp/ztg-release`
2. `npm login`, then, **from outside the repository**:
   `npm publish /tmp/ztg-release/dylantovar-zero-trust-guard-0.1.0.tgz --access public`
   `npm publish /tmp/ztg-release/dylantovar-zero-trust-guard-cli-0.1.0.tgz --access public`
3. On GitHub, create the environment `npm` with yourself as **required reviewer**, and limit it to `v*` tags. Do this before anything else below: if a tag is pushed while the environment does not exist, GitHub creates it without protection and publishes with no approval.
4. Right before the next release, not earlier: on npmjs.com, in each package's settings, add a trusted publisher: GitHub Actions, repository `dylan-tovar/zero-trust-guard`, workflow `release.yml`, environment `npm`. Under allowed actions, enable **`npm publish`**: by default only staged publishing is allowed, and the workflow publishes directly. A new configuration expires unless it publishes successfully within 2 days ([npm docs](https://docs.npmjs.com/trusted-publishers)).
5. After that release succeeds, set each package's publishing access to **Require two-factor authentication and disallow tokens**.

## Every release

1. Raise `version` in both `package.json` files and merge it to `main`.
2. `git tag v<version> && git push origin v<version>`
3. Approve the `publish` job when CI finishes.

If the CLI fails to publish after the SDK did, publish the CLI by hand from the packed tarball: re-running the job stops at the SDK, which already exists.

## Demo images

The `images` job of the release workflow pushes `ghcr.io/dylan-tovar/ztg-demo-api`, `ztg-risk-engine` and `ztg-console`, for `linux/amd64` and `linux/arm64`, tagged with the version without the `v` (`0.1.2`). It runs only after `publish` succeeds, and `guard-cli demo` pulls the tag equal to its own version.

**Once, after the first release that pushes them:** GHCR creates each package as private. In GitHub, under your profile's **Packages**, open each of the three, then **Package settings → Change visibility → Public**. Until then `demo` fails with an authorization error when it pulls. Check it from a machine that is not signed in to GHCR: `docker pull ghcr.io/dylan-tovar/ztg-console:<version>`.
