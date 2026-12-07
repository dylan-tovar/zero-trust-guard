import { NextResponse, type NextRequest } from 'next/server';
import { sessionCookieName } from '@/server/auth/cookie';

/**
 * Runs before every page. It does two cheap things: sets a Content-Security-Policy with a fresh nonce, and
 * sends visitors without a session cookie to the sign-in page. It cannot tell a real session from a made-up
 * cookie, so it is only the first line; every page and action asks the database again (`verifySession`).
 */
export function proxy(request: NextRequest): NextResponse {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV === 'development';
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  const { pathname } = request.nextUrl;
  if (pathname !== '/login' && !request.cookies.has(sessionCookieName())) {
    const redirect = NextResponse.redirect(new URL('/login', request.url));
    redirect.headers.set('Content-Security-Policy', csp);
    return redirect;
  }

  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  // Static files and the health check need neither a session nor a policy.
  matcher: ['/((?!api/health|_next/static|_next/image|favicon.ico).*)'],
};
