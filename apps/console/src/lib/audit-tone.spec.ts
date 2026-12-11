import { describe, expect, it } from 'vitest';
import { auditTone } from './audit-tone.ts';

describe('auditTone', () => {
  it('marks blocks in red, releases in amber and a clean verification in green', () => {
    for (const action of ['block_session', 'block_manual', 'block_ip']) expect(auditTone(action)).toBe('danger');
    for (const action of ['unblock', 'lift_restriction']) expect(auditTone(action)).toBe('warn');
    expect(auditTone('audit_verify')).toBe('ok');
  });

  it('leaves every other record neutral, including actions it has never seen', () => {
    for (const action of ['policy_publish', 'allowlist_add', 'something_new', '']) expect(auditTone(action)).toBe('neutral');
  });
});
