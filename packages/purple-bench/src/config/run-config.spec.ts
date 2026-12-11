import { describe, expect, it } from 'vitest';
import { actionsFor, profileFor, SPECIAL_STEP } from '../domain/legit-behavior.js';
import { runConfig, smokeConfig } from './run-config.js';

describe('smokeConfig', () => {
  it("has users who ask for another user's order, so the gate can catch it being served", () => {
    const { legit } = smokeConfig(runConfig({}));
    const requests = Array.from({ length: legit.users }, (_, i) =>
      actionsFor(profileFor(i), SPECIAL_STEP, '/products', { foreign: [7, 9], pick: (min) => min }),
    ).flatMap((actions) => actions.requests);
    expect(requests.some((request) => request.expected === 404)).toBe(true);
  });
});
