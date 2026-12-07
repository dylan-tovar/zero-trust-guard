import type { ChainReport } from '@/server/engine/types';

/** What an action answers to the form that sent it. Plain data: it crosses to the browser. */
export interface ActionState {
  readonly error?: string;
  readonly message?: string;
  readonly report?: ChainReport;
}
