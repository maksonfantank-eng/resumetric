import test from 'node:test';
import assert from 'node:assert/strict';
import { assessVacancy } from '../lib/ats-review.js';

test('vacancy check separates word matches from requirements needing review',()=>{
  const r=assessVacancy({skills:'Excel, наставничество',vacancy:'Требуется Excel; опыт руководства от 3 лет.'});
  assert.equal(r.status,'manual_review');
  assert.deepEqual(r.requirements[0].matches,['Excel']);
  assert.equal(r.requirements[1].status,'needs_review');
  assert.match(r.notice,/не гарантируется/);
});
test('missing vacancy cannot be reported as passed',()=>{
  const r=assessVacancy({skills:'Excel'});
  assert.equal(r.status,'not_checked');
  assert.equal(r.requirements.length,0);
});
test('long vacancy explicitly states when not all fragments were shown',()=>{
  const vacancy=Array.from({length:21},(_,i)=>`Требование ${i+1}`).join(';');
  const result=assessVacancy({skills:'Excel',vacancy});
  assert.equal(result.requirements.length,20);
  assert.match(result.notice,/остальные проверьте отдельно/);
});
