/**
 * One thing `init` intends to do. Every step first produces actions (nothing
 * is written), so the preview, `--dry-run` and the real run all share them.
 *
 * - `create` / `update`: a file will be written with `after`.
 * - `skip`: already done or intentionally left alone; `note` says why.
 * - `manual`: could not be done safely; `note` holds what the user must do.
 */
export type ActionStatus = 'create' | 'update' | 'skip' | 'manual';

export interface FileAction {
  readonly id: string;
  readonly description: string;
  readonly path: string;
  readonly status: ActionStatus;
  /** Current file content, when it exists (for the diff). */
  readonly before?: string;
  /** Final file content, for `create` and `update`. */
  readonly after?: string;
  readonly note?: string;
  /** The content holds a secret and must never be shown in a preview. */
  readonly secret?: boolean;
  /** Needs an explicit yes (or `--yes`) before it is applied. */
  readonly confirm?: string;
}
