/** The package's own version, sent with every event so the engine knows which SDK it is hearing from. */
export const SDK_VERSION: string = (require('../package.json') as { version: string }).version;
