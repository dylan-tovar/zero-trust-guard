import type { ProjectInfo } from '../detect/project.js';
import type { Mode } from '../options.js';

export const SDK_PACKAGE = '@dylantovar/zero-trust-guard';

export interface InstallPlan {
  readonly status: 'run' | 'skip';
  readonly command?: string;
  readonly args?: readonly string[];
  readonly packages: readonly string[];
  readonly note?: string;
}

/** A path or tarball is used as given; a bare version becomes `name@version`. */
function sdkArgument(spec: string | undefined): string {
  if (!spec) return SDK_PACKAGE;
  const isPath = /^(\.|\/|~|file:)/.test(spec) || /\.(tgz|tar\.gz)$/.test(spec);
  return isPath ? spec : `${SDK_PACKAGE}@${spec}`;
}

const VERB: Record<string, string> = { pnpm: 'add', yarn: 'add', bun: 'add', npm: 'install' };

/** Decides what to install. Runs nothing. */
export function planInstall(
  project: Pick<ProjectInfo, 'packageManager' | 'hasDependency'>,
  options: { mode: Mode; sdkSpec?: string; skipInstall: boolean },
): InstallPlan {
  if (options.skipInstall) return { status: 'skip', packages: [], note: '--skip-install was given' };

  const packages: string[] = [];
  if (!project.hasDependency(SDK_PACKAGE)) packages.push(sdkArgument(options.sdkSpec));
  if (options.mode === 'full' && !project.hasDependency('jose')) packages.push('jose');
  if (packages.length === 0) return { status: 'skip', packages, note: 'already in package.json' };

  return {
    status: 'run',
    command: project.packageManager,
    args: [VERB[project.packageManager]!, ...packages],
    packages,
  };
}
