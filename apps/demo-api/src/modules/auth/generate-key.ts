// Command: prints a new ES256 private JWK for ACCESS_TOKEN_PRIVATE_JWK. Run it after `pnpm build`.
import { generatePrivateJwk } from './access-token-keys.js';

process.stdout.write(`ACCESS_TOKEN_PRIVATE_JWK='${await generatePrivateJwk()}'\n`);
