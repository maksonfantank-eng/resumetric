import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateConversation } from '../public/conversation.js';

test('preserves all previous chats and puts their messages into one conversation once', () => {
  const state={chatId:'1700000000002',messages:[{role:'user',text:'Текущий'}],history:[{id:'1700000000001',messages:[{role:'user',text:'Первый'}]},{id:'1700000000003',messages:[{role:'user',text:'Последний'}]}],career:{role:'Аналитик'}};
  const original=structuredClone(state);
  migrateConversation(state);
  assert.deepEqual(state.messages.map(m=>m.text),['Первый','Текущий','Последний']);
  assert.deepEqual(state.legacyConversations,{chatId:original.chatId,messages:original.messages,history:original.history});
  assert.deepEqual(state.career,original.career);
  const once=structuredClone(state);migrateConversation(state);assert.deepEqual(state,once);
});

test('a fresh account has an empty conversation', () => {
  const state={};migrateConversation(state);assert.deepEqual(state.messages,[]);assert.equal(state.singleConversationVersion,1);
});
