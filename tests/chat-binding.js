// Run with node tests/chat-binding.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const handlers = {}, sent = [], bubbles = [], animations = [];
let chats = [], created = 0;
const Chat = {
  listChats: async opts => {
    assert.equal(opts.sort_by, 'updatedAt');
    assert.equal(opts.sort_order, 'desc');
    return {chats: chats.slice(0, opts.limit)};
  },
  listAll: async () => ({chats}),
  createNew: async () => { created++; return {chatId:'new'}; },
  sendMessage: async (text, id) => { sent.push(id); return {aiResponse:'OK'}; }
};
const env = {exports:{}, Tools:{Chat}, ToolPkg:{ipc:{on:(n,f)=>handlers[n]=f}}, bubbles, animations};
vm.runInNewContext(fs.readFileSync('clawd_pet/main.js','utf8') + `
  settings = deepMerge(DEFAULTS, {chat:{autoCreate:true}});
  waitForInit = async () => {};
  saveSettings = async () => true;
  stopSpeech = bubbleCall = setWork = bump = speak = () => {};
  sayText = text => bubbles.push(text);
  petPlay = anim => animations.push(anim);
  this.chat = () => settings.chat;
  this.isBusy = () => busy;
`, env);
const send = () => handlers['clawd.send']({text:'hello'});
(async () => {
  assert.ok((await send()).needsBinding);
  assert.match(bubbles.pop(),/绑定对话/);
  assert.equal(env.isBusy(),false);
  assert.equal(created,0);
  assert.deepEqual(sent,[]);
  chats = [{id:'a',title:'A'}];
  assert.equal((await send()).chatId,'a');
  chats.unshift({id:'b',title:'B'});
  assert.equal((await send()).chatId,'b');
  assert.equal(env.chat().boundTitle,'B');
  env.exports.onChatMessageHook({eventName:'message_persisted',eventPayload:{sender:'user',chatId:'a'}});
  assert.equal(env.chat().chatId,'a');
  await handlers['clawd.bind_chat']({chatId:'a',title:'A'});
  assert.equal(env.chat().followLatest,false);
  assert.equal((await send()).chatId,'a');
  chats.pop();
  assert.ok((await send()).needsBinding);
  assert.equal(env.chat().chatId,'');
  await handlers['clawd.set_config']({patch:{chat:{followLatest:true}}});
  assert.equal(env.chat().chatId,'b');
  Chat.listChats = async () => { throw Error('offline'); };
  assert.ok((await send()).needsBinding);
  assert.match(bubbles.pop(),/重试/);
  assert.deepEqual(sent,['a','b','a']);
  assert.equal(created,0);
  assert.ok(!animations.includes('error'));
  console.log('Chat binding checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
