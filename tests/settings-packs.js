// Run with node tests/settings-packs.js. Simulate Operit IPC and storage.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const handlers = {};
const id = 'a'.repeat(64);
const env = {
  exports:{}, id, saved:{}, inbox:'', writable:true,
  Tools:{Files:{list:async () => {throw Error('denied');}}},
  ToolPkg:{ipc:{on:(name, fn) => handlers[name]=fn}},
  setTimeout:()=>{}, clearTimeout:()=>{}
};
const main = fs.readFileSync('clawd_pet/main.js','utf8')
  .replace('const BUILTIN_WHALE = null;', 'const BUILTIN_WHALE = {manifest:{displayName:"溟月"}};')
  .replace("const BUILTIN_WHALE_ATLAS = '';", 'const BUILTIN_WHALE_ATLAS = {};');
vm.runInNewContext(main + `
  waitForInit = async () => {};
  readState = async () => ({state:'ok',value:saved});
  saveSettings = async () => { if (!writable) return false; saved=settings; return true; };
  hostReady = true;
  Host = {callStatic:()=>inbox};
  hideGallery = async () => {};
  builtinWhale = () => ({meta:{name:'溟月'},spr:{},canvas:{}});
  readPetPack = async key => {
    if (key !== id) throw Error('bad pack');
    return {meta:{name:'Custom',format:'codex'},spr:{},canvas:{}};
  };
  buildPetHtml = async () => {await buildSpr();return 'html';};
  pushConfig = () => {};
  this.reload = loadSettings;
  this.source = async () => {await buildSpr();return sprSrc;};
`, env);
global.ToolPkg = {ipc:{call:(name,p) => handlers[name](p)}};
const api = require('../clawd_pet/packages/clawd.js');
const screen = require('../clawd_pet/ui/settings/index.ui.js').default;
const state = {}, refs = {};
const ctx = {
  useState:(k,v) => [k in state ? state[k] : v, x => state[k]=x],
  useRef:(k,v) => refs[k] ||= {current:v},
  UI:new Proxy({}, {get:()=> (props,kids) => ({...props,kids})}),
  callTool:async (key,p) => {
    const tool = key.split(':').pop();
    if (['clawd_status','clawd_archive'].includes(tool)) return {};
    return api[tool](p);
  }
};
function click(label) {
  function find(node) {
    if (node.onClick && JSON.stringify(node).includes('"text":"'+label+'"')) return node;
    for (const child of node.kids || []) {
      const match = find(child);
      if (match) return match;
    }
  }
  const row = find(screen(ctx));
  assert.ok(row,label);
  return row.onClick();
}
(async () => {
  await env.reload();
  assert.equal(await env.source(),'inline');
  await screen(ctx).onLoad();
  assert.equal(state.packs.active,'clawd');
  assert.match(state.packs.warning,/权限/);
  await click('溟月');
  assert.equal(await env.source(),'builtin-whale');
  await click('加载 ZIP');
  assert.match(state.packNote,/pet-import.zip/);
  assert.equal(state.packs.active,'whale');
  env.inbox=id;
  env.Tools.Files.list=async () => ({entries:[{name:id}]});
  await click('加载 ZIP');
  assert.equal(state.packs.active,id);
  await env.reload();
  assert.equal(await env.source(),'petpack');
  await click('小螃蟹 Clawd');
  assert.equal(env.saved.pet.lastImportedPack,id);
  assert.equal(await env.source(),'inline');
  env.writable=false;
  await click('Custom');
  assert.equal(state.packs.active,'clawd');
  assert.match(state.packNote,/失败/);
  env.writable=true;
  env.saved={pet:{visible:false,packId:''}};
  await env.reload();
  assert.equal((await api.clawd_petpack_list()).active,'clawd');
  assert.ok((await api.clawd_petpack_select({id:'whale'})).ok);
  assert.equal(env.saved.pet.visible,false);
  await api.clawd_petpack_select({id:'default'});
  assert.equal(env.saved.pet.packId,'clawd');
  console.log('Settings and pet pack checks passed');
})().catch(e=>{ console.error(e); process.exitCode=1; });
