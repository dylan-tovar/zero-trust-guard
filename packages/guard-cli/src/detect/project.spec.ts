import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeProject, nestPackageJson } from '../test-support/fixture.js';
import { DetectionError, detectProject } from './project.js';

describe('detectProject: what is not a supported project', () => {
  it('aborts without package.json', async () => {
    const cwd = await makeProject({});
    await expect(detectProject(cwd)).rejects.toThrow(/package\.json/);
  });

  it('aborts when @nestjs/core is missing and says so', async () => {
    const cwd = await makeProject({ 'package.json': { name: 'x', dependencies: { express: '^4' } } });
    const err = await detectProject(cwd).catch((e) => e);
    expect(err).toBeInstanceOf(DetectionError);
    expect(err.message).toMatch(/@nestjs\/core/);
  });

  const SDK = '@dylantovar/zero-trust-guard';
  const withSdk = (platform: string, range: string) => ({
    'package.json': { dependencies: { '@nestjs/core': '^11.0.0', [platform]: '^11.0.0', [SDK]: range } },
    'package-lock.json': '{}',
  });

  it('warns when a Fastify project already has an SDK older than 0.3.0', async () => {
    const cwd = await makeProject(withSdk('@nestjs/platform-fastify', '^0.2.0'));
    const { warnings } = await detectProject(cwd);
    expect(warnings).toEqual([expect.stringContaining('npm install @dylantovar/zero-trust-guard@^0.3.0')]);
    expect(warnings[0]).toContain('0.2.0');
  });

  it('judges the installed SDK version over the declared range', async () => {
    const cwd = await makeProject({
      ...withSdk('@nestjs/platform-fastify', '>=0.2.0'),
      [`node_modules/${SDK}/package.json`]: { version: '0.3.0' },
    });
    expect((await detectProject(cwd)).warnings).toEqual([]);
  });

  it.each([
    ['a current SDK on Fastify', '@nestjs/platform-fastify', '^0.3.0'],
    ['a version that cannot be read', '@nestjs/platform-fastify', 'workspace:*'],
    ['an older SDK on Express', '@nestjs/platform-express', '^0.2.0'],
  ])('does not warn about %s', async (_name, platform, range) => {
    const cwd = await makeProject(withSdk(platform, range));
    expect((await detectProject(cwd)).warnings).toEqual([]);
  });

  it('accepts a Fastify project', async () => {
    const cwd = await makeProject({
      'package.json': {
        dependencies: { '@nestjs/core': '^11.0.0', '@nestjs/platform-fastify': '^11.0.0' },
      },
    });
    await expect(detectProject(cwd)).resolves.toMatchObject({ nestMajor: 11 });
  });

  it('aborts when no HTTP platform is installed', async () => {
    const cwd = await makeProject({ 'package.json': { dependencies: { '@nestjs/core': '^11.0.0' } } });
    await expect(detectProject(cwd)).rejects.toThrow(/platform-express or @nestjs\/platform-fastify/);
  });

  it.each(['^9.4.0', '8.0.0', '~7.6.0'])('aborts on unsupported Nest %s', async (range) => {
    const cwd = await makeProject({
      'package.json': nestPackageJson({ dependencies: { '@nestjs/core': range, '@nestjs/platform-express': range } }),
    });
    await expect(detectProject(cwd)).rejects.toThrow(/10, 11 or 12/);
  });

  it('reports invalid package.json clearly', async () => {
    const cwd = await makeProject({ 'package.json': '{ nope' });
    await expect(detectProject(cwd)).rejects.toThrow(/package\.json/);
  });
});

describe('detectProject: supported projects', () => {
  it.each([
    ['^10.0.0', 10],
    ['^11.1.0', 11],
    ['^12.0.1', 12],
  ])('accepts Nest %s', async (range, major) => {
    const cwd = await makeProject({
      'package.json': nestPackageJson({ dependencies: { '@nestjs/core': range, '@nestjs/platform-express': range } }),
    });
    expect((await detectProject(cwd)).nestMajor).toBe(major);
  });

  it('prefers the installed version over the declared range', async () => {
    const cwd = await makeProject({
      'package.json': nestPackageJson({ dependencies: { '@nestjs/core': '^11.0.0', '@nestjs/platform-express': '^11.0.0' } }),
      'node_modules/@nestjs/core/package.json': { version: '12.0.3' },
    });
    expect((await detectProject(cwd)).nestMajor).toBe(12);
  });

  it('finds dependencies in devDependencies too', async () => {
    const cwd = await makeProject({
      'package.json': {
        devDependencies: { '@nestjs/core': '^11.0.0', '@nestjs/platform-express': '^11.0.0' },
      },
    });
    expect((await detectProject(cwd)).nestMajor).toBe(11);
  });

  it('warns, but continues, when the version cannot be determined', async () => {
    const cwd = await makeProject({
      'package.json': nestPackageJson({ dependencies: { '@nestjs/core': 'workspace:*', '@nestjs/platform-express': 'workspace:*' } }),
    });
    const info = await detectProject(cwd);
    expect(info.nestMajor).toBeUndefined();
    expect(info.warnings.join(' ')).toMatch(/version/);
  });

  it('lists what is already installed', async () => {
    const cwd = await makeProject({
      'package.json': nestPackageJson({
        dependencies: { '@nestjs/core': '^11', '@nestjs/platform-express': '^11', '@dylantovar/zero-trust-guard': '^0.1.0' },
      }),
    });
    expect((await detectProject(cwd)).hasDependency('@dylantovar/zero-trust-guard')).toBe(true);
  });
});

describe('package manager detection', () => {
  const pm = async (files: Record<string, string>, extra: Record<string, unknown> = {}) =>
    detectProject(await makeProject({ 'package.json': nestPackageJson(extra), ...files }));

  it.each([
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['package-lock.json', 'npm'],
    ['bun.lock', 'bun'],
    ['bun.lockb', 'bun'],
  ])('%s -> %s', async (lock, expected) => {
    const info = await pm({ [lock]: '' });
    expect(info.packageManager).toBe(expected);
    expect(info.packageManagerDetected).toBe(true);
  });

  it('falls back to npm with a notice when there is no lock file', async () => {
    const info = await pm({});
    expect(info.packageManager).toBe('npm');
    expect(info.packageManagerDetected).toBe(false);
    expect(info.warnings.join(' ')).toMatch(/lock file/);
  });

  it('uses the packageManager field when there is no lock file', async () => {
    const info = await pm({}, { packageManager: 'pnpm@12.26.0' });
    expect(info.packageManager).toBe('pnpm');
    expect(info.packageManagerDetected).toBe(true);
  });

  it('finds the lock file of a workspace root above the project', async () => {
    const root = await makeProject({
      'pnpm-lock.yaml': '',
      'apps/api/package.json': nestPackageJson(),
    });
    const info = await detectProject(join(root, 'apps/api'));
    expect(info.packageManager).toBe('pnpm');
    expect(info.warnings.join(' ')).toMatch(/workspace root/);
  });

  it('warns about several lock files and picks pnpm first', async () => {
    const info = await pm({ 'package-lock.json': '', 'pnpm-lock.yaml': '' });
    expect(info.packageManager).toBe('pnpm');
    expect(info.warnings.join(' ')).toMatch(/several lock files/);
  });
});
