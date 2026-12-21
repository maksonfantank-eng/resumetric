import test from 'node:test';
import assert from 'node:assert/strict';
import {mask, restore} from '../lib/privacy.js';
import {respond} from '../lib/assistant.js';

test('known profile data, email and phone are masked and recoverable', () => {
  const input = 'Иван Примеров, ivan@example.org, +7 999 111-22-33';
  const result = mask(input, {name:'Иван Примеров'});
  assert.ok(!result.text.includes('Иван Примеров'));
  assert.ok(!result.text.includes('ivan@example.org'));
  assert.ok(!result.text.includes('999 111'));
  assert.equal(restore(result.text,result.mapping),input);
});
test('offline assistant asks for evidence instead of producing achievements', () => {
  const output = respond({message:'Собери резюме',mode:'grow'});
  assert.match(output,/уточните/i);
  assert.match(output,/результат/i);
});
