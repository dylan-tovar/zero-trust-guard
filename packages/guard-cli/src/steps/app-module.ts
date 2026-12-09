import { access, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import type { SourceFile } from 'ts-morph';
import type { Mode } from '../options.js';
import type { FileAction } from '../plan/actions.js';
import { renderTemplate } from '../render.js';

const SDK = '@dylantovar/zero-trust-guard';

interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

interface NeededImport {
  readonly module: string;
  readonly name: string;
}

/** The change could not be made safely; `reason` is for the message. */
class Unsafe extends Error {}

const exists = (path: string) => access(path).then(() => true, () => false);

async function createProject() {
  const { Project } = await import('ts-morph'); // heavy: load only when we really patch
  return new Project({ useInMemoryFileSystem: true, skipFileDependencyResolution: true });
}

function syntaxErrors(project: Awaited<ReturnType<typeof createProject>>, sf: SourceFile): boolean {
  return project.getProgram().getSyntacticDiagnostics(sf).length > 0;
}

/** Where is the root module? Follows `NestFactory.create(X)` in main.ts, then falls back to app.module.ts. */
async function locateRootModule(root: string): Promise<{ path: string; className?: string } | undefined> {
  const main = join(root, 'src/main.ts');
  if (await exists(main)) {
    const project = await createProject();
    const sf = project.createSourceFile('main.ts', await readFile(main, 'utf8'));
    const { SyntaxKind } = await import('ts-morph');
    const call = sf
      .getDescendantsOfKind(SyntaxKind.CallExpression)
      .find((c) => c.getExpression().getText() === 'NestFactory.create' && c.getArguments()[0]?.getKind() === SyntaxKind.Identifier);
    const local = call?.getArguments()[0]?.getText();
    const decl = local
      ? sf.getImportDeclarations().find((d) => d.getNamedImports().some((n) => (n.getAliasNode()?.getText() ?? n.getName()) === local))
      : undefined;
    const spec = decl?.getModuleSpecifierValue();
    if (decl && spec?.startsWith('.')) {
      const named = decl.getNamedImports().find((n) => (n.getAliasNode()?.getText() ?? n.getName()) === local)!;
      const base = join(dirname(main), spec.replace(/\.(js|ts)$/, ''));
      for (const candidate of [`${base}.ts`, join(base, 'index.ts')]) {
        if (await exists(candidate)) return { path: candidate, className: named.getName() };
      }
    }
  }
  const fallback = join(root, 'src/app.module.ts');
  return (await exists(fallback)) ? { path: fallback, className: 'AppModule' } : undefined;
}

const leadingWhitespace = (text: string, pos: number) => {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))![0];
};
const startsOwnLine = (text: string, pos: number) => text.slice(text.lastIndexOf('\n', pos - 1) + 1, pos).trim() === '';

/** The Redis URL expression: from the project's own settings when it splits them into host and password. */
function redisUrl(q: string, hostVariables: boolean): string {
  if (!hostVariables) return `process.env.REDIS_URL ?? ${q}redis://localhost:6379${q}`;
  const auth = `\${process.env.REDIS_PASSWORD ? \`:\${encodeURIComponent(process.env.REDIS_PASSWORD)}@\` : ${q}${q}}`;
  const address = `\${process.env.REDIS_HOST ?? ${q}localhost${q}}:\${process.env.REDIS_PORT ?? 6379}`;
  return `process.env.REDIS_URL ?? \`redis://${auth}${address}\``;
}

/** Renders the `forRoot` call and re-indents it with the file's indentation unit. */
async function renderCall(mode: Mode, q: string, unit: string, eol: string, continuationIndent: string, hostVariables: boolean) {
  const raw = (await renderTemplate('zero-trust-module.ts.ejs', { mode, q, redisUrl: redisUrl(q, hostVariables) })).trimEnd().split('\n');
  return raw
    .map((line, i) => {
      const spaces = /^ */.exec(line)![0].length;
      const body = unit.repeat(spaces / 2) + line.slice(spaces);
      return i === 0 ? body : continuationIndent + body;
    })
    .join(eol);
}

function neededImports(mode: Mode): NeededImport[] {
  const list = [{ module: SDK, name: 'ZeroTrustModule' }];
  if (mode === 'full') list.push({ module: 'jose', name: 'createRemoteJWKSet' });
  return list;
}

function importEdits(sf: SourceFile, text: string, needed: NeededImport[], q: string, eol: string): Edit[] {
  const edits: Edit[] = [];
  const declarations = sf.getImportDeclarations();
  const fresh: NeededImport[] = [];
  for (const need of needed) {
    const existing = declarations.find(
      (d) => d.getModuleSpecifierValue() === need.module && !d.isTypeOnly() && !d.getNamespaceImport() && d.getNamedImports().length > 0,
    );
    if (!existing) {
      fresh.push(need);
    } else if (!existing.getNamedImports().some((n) => n.getName() === need.name)) {
      const last = existing.getNamedImports().at(-1)!;
      edits.push({ start: last.getEnd(), end: last.getEnd(), text: `, ${need.name}` });
    }
  }
  if (fresh.length > 0) {
    const lines = fresh.map((n) => `import { ${n.name} } from ${q}${n.module}${q};`);
    const last = declarations.at(-1);
    if (last) edits.push({ start: last.getEnd(), end: last.getEnd(), text: eol + lines.join(eol) });
    else edits.push({ start: 0, end: 0, text: lines.join(eol) + eol + eol });
  }
  return edits;
}

async function moduleEdits(sf: SourceFile, text: string, className: string | undefined, mode: Mode, eol: string, q: string, hostVariables: boolean): Promise<Edit[]> {
  const { SyntaxKind } = await import('ts-morph');
  const classes = sf.getClasses().filter((c) => c.getDecorator('Module'));
  const target = className ? classes.find((c) => c.getName() === className) : undefined;
  const chosen = target ?? (classes.length === 1 && !className ? classes[0] : undefined) ?? classes.find((c) => c.getName() === 'AppModule');
  if (!chosen) throw new Unsafe(classes.length === 0 ? 'no @Module class found' : 'could not tell which @Module class is the root module');

  const args = chosen.getDecorator('Module')!.getArguments();
  const obj = args.length === 1 && args[0]!.isKind(SyntaxKind.ObjectLiteralExpression) ? args[0].asKindOrThrow(SyntaxKind.ObjectLiteralExpression) : undefined;
  if (!obj) throw new Unsafe('the @Module metadata is not an object literal');
  if (obj.getProperties().some((p) => p.isKind(SyntaxKind.SpreadAssignment))) throw new Unsafe('the @Module metadata uses a spread');

  const decoratorIndent = leadingWhitespace(text, chosen.getDecorator('Module')!.getStart());
  const props = obj.getProperties();
  const multiLine = props.length > 0 && props[0]!.getStartLineNumber() !== obj.getStartLineNumber();
  const tabs = /^\t/m.test(text);
  const firstIndent = multiLine ? leadingWhitespace(text, props[0]!.getStart()) : decoratorIndent + (tabs ? '\t' : '  ');
  const unit = tabs ? '\t' : firstIndent.slice(decoratorIndent.length) || '  ';

  const importsProp = props.find((p) => p.isKind(SyntaxKind.PropertyAssignment) && p.getName() === 'imports') ?? props.find((p) => p.getKind() === SyntaxKind.ShorthandPropertyAssignment && (p as { getName(): string }).getName() === 'imports');
  const propIndent = importsProp ? leadingWhitespace(text, importsProp.getStart()) : firstIndent;
  const elemIndent = propIndent + unit;
  const call = await renderCall(mode, q, unit, eol, elemIndent, hostVariables);
  const body = (pad: string) => `[${eol}${elemIndent}${call},${eol}${pad}]`;

  if (!importsProp) {
    const block = `imports: ${body(propIndent)},`;
    if (props.length === 0) {
      return [{ start: obj.getStart(), end: obj.getEnd(), text: `{${eol}${propIndent}${block}${eol}${decoratorIndent}}` }];
    }
    return [{ start: obj.getStart() + 1, end: obj.getStart() + 1, text: `${eol}${propIndent}${block}` }];
  }

  const assignment = importsProp.asKind(SyntaxKind.PropertyAssignment);
  const array = assignment?.getInitializer()?.asKind(SyntaxKind.ArrayLiteralExpression);
  if (!array) throw new Unsafe('`imports` is not an array literal');

  const elements = array.getElements();
  const hasComments = /\/\/|\/\*/.test(array.getText());
  if (elements.length === 0) {
    if (hasComments) throw new Unsafe('the `imports` array contains comments');
    return [{ start: array.getStart(), end: array.getEnd(), text: body(propIndent) }];
  }

  const anchor = [...elements].reverse().find((e) => e.getText().startsWith('ConfigModule')) ?? elements.at(-1)!;
  const ownLines = elements.every((e) => startsOwnLine(text, e.getStart()));
  if (array.getStartLineNumber() !== array.getEndLineNumber() && ownLines) {
    const indent = leadingWhitespace(text, anchor.getStart());
    const inline = await renderCall(mode, q, unit, eol, indent, hostVariables);
    return [{ start: anchor.getEnd(), end: anchor.getEnd(), text: `,${eol}${indent}${inline}` }];
  }
  if (hasComments) throw new Unsafe('the `imports` array contains comments');
  const items = elements.flatMap((e) => (e === anchor ? [e.getText(), call] : [e.getText()]));
  if (!elements.includes(anchor)) items.push(call);
  return [{ start: array.getStart(), end: array.getEnd(), text: `[${eol}${items.map((i) => `${elemIndent}${i},`).join(eol)}${eol}${propIndent}]` }];
}

async function manualNote(root: string, file: string | undefined, mode: Mode, reason: string, hostVariables: boolean): Promise<string> {
  const q = "'";
  const call = await renderCall(mode, q, '  ', '\n', '    ', hostVariables);
  const imports = neededImports(mode).map((n) => `import { ${n.name} } from ${q}${n.module}${q};`).join('\n');
  const where = file ? `the \`imports\` array of @Module in ${relative(root, file)}` : 'the `imports` array of your root module';
  return `Could not register the module automatically (${reason}). Add this to ${where}:\n\n${imports}\n\n@Module({\n  imports: [\n    ${call},\n  ],\n})\n`;
}

/**
 * Plans registering `ZeroTrustModule.forRoot(...)` in the root module. It only
 * edits when it can do so safely (checked on the syntax tree); otherwise it
 * leaves the file alone and returns a `manual` action holding the snippet.
 * Every other byte of the file is preserved: edits are exact text insertions.
 */
export async function planAppModule(input: { root: string; mode: Mode; hostVariables?: boolean }): Promise<FileAction> {
  const { root, mode, hostVariables = false } = input;
  const located = await locateRootModule(root);
  const base = { id: 'app-module', description: 'Register ZeroTrustModule in the root module' } as const;
  if (!located) {
    return { ...base, path: join(root, 'src/app.module.ts'), status: 'manual', note: await manualNote(root, undefined, mode, 'no root module found', hostVariables) };
  }
  const { path } = located;
  const text = await readFile(path, 'utf8');
  const manual = async (reason: string): Promise<FileAction> => ({ ...base, path, status: 'manual', note: await manualNote(root, path, mode, reason, hostVariables) });

  const project = await createProject();
  const sf = project.createSourceFile('root.module.ts', text);
  if (syntaxErrors(project, sf)) return manual('the file has syntax errors');

  const { SyntaxKind } = await import('ts-morph');
  if (sf.getDescendantsOfKind(SyntaxKind.Identifier).some((i) => i.getText() === 'ZeroTrustModule')) {
    return { ...base, path, status: 'skip', note: 'ZeroTrustModule is already registered' };
  }

  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const quoteChar = sf.getImportDeclarations()[0]?.getModuleSpecifier().getText()[0];
  const q = quoteChar === '"' ? '"' : "'";

  let edits: Edit[];
  try {
    edits = [...(await moduleEdits(sf, text, located.className, mode, eol, q, hostVariables)), ...importEdits(sf, text, neededImports(mode), q, eol)];
  } catch (error) {
    if (error instanceof Unsafe) return manual(error.message);
    throw error;
  }

  let after = text;
  for (const e of [...edits].sort((a, b) => b.start - a.start)) after = after.slice(0, e.start) + e.text + after.slice(e.end);

  // Safety net: never hand back code that does not parse.
  const check = (await createProject()).createSourceFile('check.ts', after);
  if (check.getProject().getProgram().getSyntacticDiagnostics(check).length > 0) return manual('the generated edit did not parse');

  return { ...base, path, status: 'update', before: text, after };
}
