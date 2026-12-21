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
  readState = async () => ({state:'ok', value:JSON.parse(JSON.stringify(saved))});
  this.reload = loadSettings;
  waitForInit = async () => {};
  saveSettings = async () => { saved = JSON.parse(JSON.stringify(settings)); return true; };
  stopSpeech = bubbleCall = setWork = bump = speak = () => {};
  sayText = text => bubbles.push(text);
  petPlay = anim => animations.push(anim);
  this.chat = () => settings.chat;
  this.isBusy = () => busy;
`, env);
const send = () => handlers['clawd.send']({text:'hello'});
(async () => {
  // 1.0.13 only stored chatId. Activity in B must not redirect a message for A.
  chats = [{id:'b',title:'B'}, {id:'a',title:'A'}];
  env.saved = {chat:{chatId:'a'}};
  await env.reload();
  env.exports.onChatMessageHook({eventName:'message_persisted',eventPayload:{sender:'user',chatId:'b'}});
  await handlers['clawd.get_config']();
  await send();
  assert.deepEqual(sent,['a']);
  assert.equal(env.chat().followLatest,false);
  await handlers['clawd.set_config']({patch:{chat:{notifyReply:true}}});
  assert.equal(env.saved.chat.followLatest,false);
  await env.reload();
  await send();
  assert.deepEqual(sent,['a','a']);
  await handlers['clawd.set_config']({patch:{chat:{followLatest:true}}});
  await send();
  assert.deepEqual(sent,['a','a','b']);
  for (const followLatest of [true,false]) {
    env.saved = {chat:{chatId:'a',followLatest}};
    await env.reload();
    assert.equal(env.chat().followLatest,followLatest);
    assert.equal((await send()).chatId,followLatest ? 'b' : 'a');
  }
  for (const saved of [{}, {chat:{chatId:'',autoCreate:true}}]) {
    env.saved = saved;
    await env.reload();
    assert.equal(env.chat().followLatest,true);
    assert.equal((await send()).chatId,'b');
  }
  sent.length = 0;
  chats = [];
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
