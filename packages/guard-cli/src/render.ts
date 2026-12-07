import ejs from 'ejs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/** `src/templates` when running from source, `dist/templates` once built: both sit next to this file. */
const TEMPLATES = new URL('./templates/', import.meta.url);

export async function renderTemplate(name: string, context: Record<string, unknown> = {}): Promise<string> {
  const source = await readFile(fileURLToPath(new URL(name, TEMPLATES)), 'utf8');
  return ejs.render(source, context);
}
