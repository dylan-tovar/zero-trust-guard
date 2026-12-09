# Contributing

Thanks for helping. Zero-Trust Guard is a small project maintained by one person, so a short conversation before a big change saves everyone time.

## Before you start

- **Bugs and ideas:** open an [issue](https://github.com/dylan-tovar/zero-trust-guard/issues/new/choose). For anything larger than a fix, describe the problem first and wait for a reply before writing code.
- **Security problems:** do not open an issue. Follow the [security policy](SECURITY.md).
- **Questions about using it:** the [README](README.md) and the package READMEs cover setup, modes and troubleshooting.

## Set up

You need Node 24, pnpm 12 and Docker.

```bash
pnpm install
docker compose up -d redis postgres   # not `pnpm up`: in pnpm that is `pnpm update`
pnpm lint && pnpm build && pnpm test && pnpm test:int
```

Build before the integration tests: the risk engine uses the SDK from its `dist`. The integration tests expect the compose database with its development password; the [README](README.md#run-the-projects-tests) explains how to use another one.

## Making a change

1. Fork, then branch from `main`.
2. Keep the change focused: one behaviour per pull request, with its tests and docs together. If you add or change a command, an option or a message, update its help text and README.
3. Write the test first when you can, and test through the public interface. A change to the guard needs a test for the mode it touches (`observe`, `rate-limit`, `full`).
4. Run `pnpm lint && pnpm build && pnpm test && pnpm test:int` and make sure all of it passes.
5. Use [Conventional Commits](https://www.conventionalcommits.org/) for messages: `feat(sdk): ...`, `fix(cli): ...`, `docs: ...`. The scope is the package or app you touched.
6. Open the pull request and fill in the template.

## What gets accepted

- Fixes with a test that fails without them.
- Features that fit the scope in [What it does not do](README.md#what-it-does-not-do), or that widen it with a clear case (for example support for Redis Cluster). Open an issue first.
- Docs that are correct and short.

Changes that weaken a check, add a dependency without a strong reason, or make the guard do work on the request path that could wait are unlikely to be merged.

## Code of conduct

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).
