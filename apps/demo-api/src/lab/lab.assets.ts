import { Injectable } from '@nestjs/common';
import { readFileSync } from 'node:fs';

export interface LabAsset {
  readonly type: string;
  readonly content: string;
}

// The only files that can be served: names from a request are looked up here, never turned into paths.
const FILES: Record<string, string> = {
  'index.html': 'text/html; charset=utf-8',
  'app.js': 'text/javascript; charset=utf-8',
  'dpop.js': 'text/javascript; charset=utf-8',
  'i18n.js': 'text/javascript; charset=utf-8',
  'lab.css': 'text/css; charset=utf-8',
};

@Injectable()
export class LabAssets {
  private readonly assets = new Map<string, LabAsset>(
    Object.entries(FILES).map(([name, type]) => [name, { type, content: readFileSync(new URL(`./static/${name}`, import.meta.url), 'utf8') }]),
  );

  find(name: string): LabAsset | undefined {
    return this.assets.get(name);
  }
}
