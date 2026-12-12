import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const ui = path.resolve(import.meta.dirname, '../src/apps/mobile/ai-messenger/ui');

test('reusable NSH controls only import NSH and other UI files', () => {
  for (const file of readdirSync(ui, { recursive: true }).filter(file => /\.tsx?$/.test(file))) {
    const filename = path.join(ui, file);
    const { importedFiles } = ts.preProcessFile(readFileSync(filename, 'utf8'));
    for (const { fileName: specifier } of importedFiles) {
      if (specifier === 'nsh' || specifier.startsWith('nsh/')) continue;
      const resolved = path.resolve(path.dirname(filename), specifier);
      assert.ok(specifier.startsWith('.') && resolved.startsWith(ui + path.sep),
        `ui/${file} imports ${specifier}; pass feature state and events through props`);
    }
  }
});
