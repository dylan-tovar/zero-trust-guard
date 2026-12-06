# @dylantovar/zero-trust-guard

NestJS SDK that guards an API with zero-trust checks.

Phase 0: the module loads and registers a global `ZeroTrustGuard` that never rejects.

```ts
@Module({ imports: [ZeroTrustModule.forRoot({ mode: 'observe' })] })
export class AppModule {}
```

Build: `pnpm --filter @dylantovar/zero-trust-guard build`
Tests: covered end to end by `apps/demo-api` until v0.1 adds unit tests.
