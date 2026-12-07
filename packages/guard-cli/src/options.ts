import { InvalidArgumentError } from 'commander';

export const MODES = ['observe', 'rate-limit', 'full'] as const;
export type Mode = (typeof MODES)[number];

export interface InitOptions {
  readonly mode: Mode;
  readonly dryRun: boolean;
  readonly yes: boolean;
  readonly skipInstall: boolean;
  readonly cwd: string;
  /** Where to get the SDK from (version, tarball or path). Defaults to the registry. For tests. */
  readonly sdkSpec?: string;
}

export function parseMode(value: string): Mode {
  if ((MODES as readonly string[]).includes(value)) return value as Mode;
  throw new InvalidArgumentError(`Invalid mode "${value}". Use one of: ${MODES.join(', ')}.`);
}
