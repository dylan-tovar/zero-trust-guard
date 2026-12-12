import 'reflect-metadata';
import { AuthController } from './auth.controller.js';

// The key the SDK's @LoginRoute() stores its options under.
const LOGIN_KEY = 'zero-trust:login';
const options = (method: 'login' | 'refresh') => Reflect.getMetadata(LOGIN_KEY, Object.getOwnPropertyDescriptor(AuthController.prototype, method)!.value as object) as { account?: (req: { body?: unknown }) => string | undefined } | undefined;

describe('AuthController', () => {
  it('marks the login route, so the SDK reports who is trying to sign in', () => {
    expect(options('login')).toBeDefined();
  });

  it('does not mark refresh: a refresh token is not a password guess', () => {
    expect(options('refresh')).toBeUndefined();
  });

  it('reads the account from the email in the body, and nothing else', () => {
    const account = options('login')!.account!;
    expect(account({ body: { email: 'ana@demo.test', password: 'secret' } })).toBe('ana@demo.test');
    expect(account({ body: {} })).toBeUndefined();
    expect(account({})).toBeUndefined();
  });
});
