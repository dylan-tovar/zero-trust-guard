import { DEFAULT_POLICY, type PolicyContent } from '../../src/domain/policy.js';

/**
 * Fixed weights for tests that assert exact scores, so calibrating `DEFAULT_POLICY` does not rewrite them.
 */
export const REFERENCE_POLICY: PolicyContent = {
  ...DEFAULT_POLICY,
  rules: {
    ...DEFAULT_POLICY.rules,
    enumeration: { enabled: true, points: 30, threshold: 10, windowSeconds: 60 },
    repeatedFailures: { enabled: true, points: 20, threshold: 10, windowSeconds: 60 },
  },
};
