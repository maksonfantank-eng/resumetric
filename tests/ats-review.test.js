import test from 'node:test';
import assert from 'node:assert/strict';
import { assessVacancy } from '../lib/ats-review.js';
import { buildResume } from '../lib/profile.js';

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
test('vacancy and preview use complete skill names, including punctuation',()=>{
  const profile={skills:'Excel, SQL, Node.js, .NET, C, C++, C#, R',vacancy:'Требуются Excel и NoSQL. Node.js и .NET; C++ и C#. Python'};
  const preview=buildResume(profile);
  assert.deepEqual(preview.mentionedSkills,['Excel','Node.js','.NET','C++','C#']);
  assert.deepEqual(preview.atsReview.requirements.map(r=>r.matches),[['Excel'],['Node.js','.NET'],['C++','C#'],[]]);
});
test('vacancy recognizes a one-letter language only as an independent word',()=>{
  const result=assessVacancy({skills:'R, C',vacancy:'Опыт R и C; RStudio и C++'});
  assert.deepEqual(result.requirements.map(r=>r.matches),[['R','C'],[]]);
});
