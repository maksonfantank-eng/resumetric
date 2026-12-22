import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { instructions, hasObviousIdentifiers } from '../lib/openai.js';

const source=await readFile('hosted/worker.js','utf8');
const imported="import { instructions, hasObviousIdentifiers } from '../lib/openai.js';";
if(!source.includes(imported))throw Error('Missing shared prompt import.');
const standalone=source.replace(imported,`const instructions = ${JSON.stringify(instructions)};\n${hasObviousIdentifiers.toString()}`);
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js',standalone);
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
