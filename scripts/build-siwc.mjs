import { readdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

for (const file of await readdir(new URL('../vendor/siwc/src/', import.meta.url))) {
  if (!file.endsWith('.ts')) continue;
  const source = await readFile(new URL(`../vendor/siwc/src/${file}`, import.meta.url), 'utf8');
  const compiled = stripTypeScriptTypes(source, { mode: 'transform' });
  await writeFile(new URL(`../vendor/siwc/dist/${file.slice(0, -3)}.js`, import.meta.url),
    '// Transpiled from OpenAI DevKit TypeScript for Resumetric. See ../LICENSE.\n' + compiled);
}
