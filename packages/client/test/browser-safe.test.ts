import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
const files = readdirSync(srcDir).filter((f) => f.endsWith('.ts'));

describe('@roast/client stays browser-safe', () => {
  it('has source files to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('%s imports no node, ink or react module and not the main protocol entry', (file) => {
    const source = readFileSync(srcDir + file, 'utf8');
    expect(source).not.toMatch(/from '(node:|ink|react)/);
    expect(source).not.toMatch(/from '@roast\/protocol'/);
  });
});
