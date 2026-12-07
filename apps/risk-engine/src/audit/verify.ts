// Command: checks the audit chain against the copies kept outside PostgreSQL. Exit code 1 when it fails.
// Needs DATABASE_URL and AUDIT_ANCHOR_FILE only. Run it after `pnpm build`.
import { Pool } from 'pg';
import { DatabaseService } from '../database/database.service.js';
import { FileAuditAnchor } from './audit-anchor.js';
import { AuditLogRepository } from './audit-log.repository.js';
import { AuditVerifier } from './audit-verifier.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  process.stderr.write('DATABASE_URL is required\n');
  process.exit(2);
}
const anchorFile = process.env.AUDIT_ANCHOR_FILE ?? './data/audit-anchor.ndjson';

const pool = new Pool({ connectionString: databaseUrl });
try {
  const report = await new AuditVerifier(new AuditLogRepository(new DatabaseService(pool)), new FileAuditAnchor(anchorFile)).verify();
  process.stdout.write(`${JSON.stringify(report)}\n`);
  process.exitCode = report.ok ? 0 : 1;
} catch (error) {
  process.stderr.write(`${JSON.stringify({ ok: false, error: (error as Error).message })}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
