/**
 * Builds the expected DPoP `htu`: the configured public origin plus the
 * request path, without query or fragment. Never reads request headers, so a
 * client behind a proxy cannot influence it.
 */
export function buildHtu(publicOrigin: string, path: string): string {
  const cut = path.search(/[?#]/);
  const clean = cut === -1 ? path : path.slice(0, cut);
  return `${publicOrigin}${clean.startsWith('/') ? clean : `/${clean}`}`;
}
