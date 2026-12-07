import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Project } from 'ts-morph';
import { describe, expect, it } from 'vitest';
import type { Mode } from '../options.js';
import { makeProject } from '../test-support/fixture.js';
import { planAppModule } from './app-module.js';

const STANDARD = `import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
`;

const CALL = `ZeroTrustModule.forRoot({
  mode: 'observe',
  redis: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' },
  riskEngine: { url: process.env.ENGINE_URL ?? '', apiKey: process.env.ENGINE_KEY ?? '' },
  publicOrigin: process.env.PUBLIC_ORIGIN || undefined,
})`;
const indentCall = (pad: string) => CALL.split('\n').map((l, i) => (i === 0 ? l : pad + l)).join('\n');

async function plan(source: string, mode: Mode = 'observe', files: Record<string, string> = {}) {
  const root = await makeProject({ 'src/app.module.ts': source, ...files });
  const action = await planAppModule({ root, mode });
  return { action, root };
}

const isValidSyntax = (code: string) => {
  const project = new Project({ useInMemoryFileSystem: true });
  const sf = project.createSourceFile('x.ts', code);
  return project.getProgram().getSyntacticDiagnostics(sf).length === 0;
};

describe('safe edits', () => {
  it('registers the module in the standard `nest new` AppModule (empty imports)', async () => {
    const { action } = await plan(STANDARD);
    expect(action.status).toBe('update');
    expect(action.after).toBe(`import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ZeroTrustModule } from '@dylantovar/zero-trust-guard';

@Module({
  imports: [
    ${indentCall('    ')},
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
`);
  });

  it('inserts after ConfigModule.forRoot, so .env is loaded first', async () => {
    const { action } = await plan(`import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CatsModule } from './cats.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    CatsModule,
  ],
})
export class AppModule {}
`);
    expect(action.after).toContain(`    ConfigModule.forRoot({ isGlobal: true }),\n    ${indentCall('    ')},\n    CatsModule,\n  ],`);
  });

  it('appends at the end when there is no ConfigModule, keeping the no-trailing-comma style', async () => {
    const { action } = await plan(`import { Module } from '@nestjs/common';

@Module({
  imports: [
    CatsModule
  ]
})
export class AppModule {}
`);
    expect(action.after).toContain(`    CatsModule,\n    ${indentCall('    ')}\n  ]`);
  });

  it('expands a single-line imports array', async () => {
    const { action } = await plan(`import { Module } from '@nestjs/common';

@Module({
  imports: [CatsModule, DogsModule],
})
export class AppModule {}
`);
    expect(action.after).toContain(`  imports: [\n    CatsModule,\n    DogsModule,\n    ${indentCall('    ')},\n  ],`);
  });

  it('adds an imports property when there is none', async () => {
    const { action } = await plan(`import { Module } from '@nestjs/common';

@Module({
  controllers: [AppController],
})
export class AppModule {}
`);
    expect(action.after).toContain(`@Module({\n  imports: [\n    ${indentCall('    ')},\n  ],\n  controllers: [AppController],\n})`);
  });

  it('handles an empty @Module({})', async () => {
    const { action } = await plan(`import { Module } from '@nestjs/common';\n\n@Module({})\nexport class AppModule {}\n`);
    expect(action.status).toBe('update');
    expect(action.after).toContain(`@Module({\n  imports: [\n    ${indentCall('    ')},\n  ],\n})`);
  });

  it('follows the file style: tabs, double quotes and CRLF', async () => {
    const source = `import { Module } from "@nestjs/common";\r\n\r\n@Module({\r\n\timports: [],\r\n})\r\nexport class AppModule {}\r\n`;
    const { action } = await plan(source);
    const after = action.after!;
    expect(after).toContain(`import { ZeroTrustModule } from "@dylantovar/zero-trust-guard";\r\n`);
    expect(after).toContain(`\t\tZeroTrustModule.forRoot({\r\n\t\t\tmode: "observe",`);
    expect(after.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('leaves every other byte of the file untouched', async () => {
    const source = `// header\nimport { Module } from '@nestjs/common';\n\n/** doc */\n@Module({\n  imports: [], // keep me\n  providers: [   Foo ,Bar],\n})\nexport class AppModule {\n  constructor( ) {}\n}\n`;
    const { action } = await plan(source);
    expect(action.after).toContain('providers: [   Foo ,Bar],');
    expect(action.after).toContain('constructor( ) {}');
    expect(action.after).toContain('// header\n');
  });

  it.each(['observe', 'rate-limit', 'full'] as const)('produces valid TypeScript in %s mode', async (mode) => {
    const { action } = await plan(STANDARD, mode);
    expect(isValidSyntax(action.after!)).toBe(true);
    expect(action.after).toContain(`mode: '${mode}'`);
  });

  it('full mode wires the access token from env vars and imports jose', async () => {
    const { action } = await plan(STANDARD, 'full');
    expect(action.after).toContain(`import { createRemoteJWKSet } from 'jose';`);
    for (const v of ['ACCESS_TOKEN_ISSUER', 'ACCESS_TOKEN_AUDIENCE', 'ACCESS_TOKEN_JWKS_URL']) {
      expect(action.after).toContain(`process.env.${v}`);
    }
    expect(action.after).toContain('createRemoteJWKSet(');
  });

  it('full mode reuses an existing jose import line instead of adding a duplicate', async () => {
    const { action } = await plan(`import { Module } from '@nestjs/common';\nimport { importJWK } from 'jose';\n\n@Module({ imports: [] })\nexport class AppModule {}\n`, 'full');
    expect(action.after!.match(/from 'jose'/g)).toHaveLength(1);
    expect(action.after).toMatch(/import \{ importJWK, createRemoteJWKSet \} from 'jose';/);
  });

  it('is idempotent: planning the result again changes nothing', async () => {
    const first = await plan(STANDARD);
    const second = await plan(first.action.after!);
    expect(second.action.status).toBe('skip');
    expect(second.action.note).toMatch(/already/);
  });
});

describe('unusual modules are never touched (and the user gets the snippet)', () => {
  const unusual: Array<[string, string]> = [
    ['imports is a variable', `import { Module } from '@nestjs/common';\nconst mods = [A];\n@Module({ imports: mods })\nexport class AppModule {}\n`],
    ['imports is a call', `import { Module } from '@nestjs/common';\n@Module({ imports: build() })\nexport class AppModule {}\n`],
    ['imports has a comment inside an empty array', `import { Module } from '@nestjs/common';\n@Module({ imports: [ /* todo */ ] })\nexport class AppModule {}\n`],
    ['metadata is a variable', `import { Module } from '@nestjs/common';\nconst meta = {};\n@Module(meta)\nexport class AppModule {}\n`],
    ['imports uses a computed spread object', `import { Module } from '@nestjs/common';\nconst x = {};\n@Module({ ...x })\nexport class AppModule {}\n`],
    ['no @Module class', `export class AppModule {}\n`],
    ['two module classes, none called AppModule', `import { Module } from '@nestjs/common';\n@Module({})\nclass A {}\n@Module({})\nclass B {}\n`],
    ['syntax error', `@Module({ imports: [ \nexport class AppModule {}\n`],
  ];

  it.each(unusual)('%s', async (_name, source) => {
    const { action, root } = await plan(source);
    expect(action.status).toBe('manual');
    expect(action.after).toBeUndefined();
    expect(action.note).toContain('ZeroTrustModule.forRoot({');
    expect(action.note).toContain("from '@dylantovar/zero-trust-guard'");
    expect(await readFile(join(root, 'src/app.module.ts'), 'utf8')).toBe(source);
  });

  it('skips when the module is already registered, even with custom options', async () => {
    const { action } = await plan(`import { ZeroTrustModule } from '@dylantovar/zero-trust-guard';\n@Module({ imports: [ZeroTrustModule.forRoot({ mode: 'full' })] })\nexport class AppModule {}\n`);
    expect(action.status).toBe('skip');
    expect(action.after).toBeUndefined();
  });
});

describe('finding the root module', () => {
  it('follows NestFactory.create in main.ts when there is no app.module.ts', async () => {
    const root = await makeProject({
      'src/main.ts': `import { NestFactory } from '@nestjs/core';\nimport { RootModule } from './root/root.module';\nasync function bootstrap() { await NestFactory.create(RootModule); }\nbootstrap();\n`,
      'src/root/root.module.ts': `import { Module } from '@nestjs/common';\n\n@Module({ imports: [] })\nexport class RootModule {}\n`,
    });
    const action = await planAppModule({ root, mode: 'observe' });
    expect(action.status).toBe('update');
    expect(action.path).toBe(join(root, 'src/root/root.module.ts'));
  });

  it('resolves ESM-style ".js" import specifiers', async () => {
    const root = await makeProject({
      'src/main.ts': `import { NestFactory } from '@nestjs/core';\nimport { AppModule } from './app.module.js';\nawait NestFactory.create(AppModule);\n`,
      'src/app.module.ts': STANDARD,
    });
    expect((await planAppModule({ root, mode: 'observe' })).status).toBe('update');
  });

  it('prefers the module main.ts bootstraps over app.module.ts', async () => {
    const root = await makeProject({
      'src/main.ts': `import { NestFactory } from '@nestjs/core';\nimport { Boot } from './boot.module';\nNestFactory.create(Boot);\n`,
      'src/boot.module.ts': `import { Module } from '@nestjs/common';\n@Module({})\nexport class Boot {}\n`,
      'src/app.module.ts': STANDARD,
    });
    expect((await planAppModule({ root, mode: 'observe' })).path).toBe(join(root, 'src/boot.module.ts'));
  });

  it('gives a manual snippet when no root module can be found', async () => {
    const root = await makeProject({});
    const action = await planAppModule({ root, mode: 'observe' });
    expect(action.status).toBe('manual');
    expect(action.note).toContain('ZeroTrustModule.forRoot({');
  });
});
