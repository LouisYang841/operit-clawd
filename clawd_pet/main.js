/*
 * Clawd on Phone — ToolPkg 主控（包级上下文，常驻）
 *
 *   · 加载原生宿主 ClawdHost（dex）
 *   · 轮询事件：戳 / 双击 / 长按 / 拖动 / 输入提交
 *   · 双击 → 输入框 → 发到绑定对话 → 过滤标签 → 分段气泡
 *   · 对子包 / UI 暴露 IPC：clawd.say / clawd.play / clawd.status / clawd.config ...
 *
 * 设计原则沿用 DS 桌宠：dex 只做 JS 做不到的事，业务全在这里。
 */
'use strict';

const PKG_ID = 'clawd_pet';
const PACKAGE_VERSION = '1.0.17'; // build-toolpkg.sh synchronizes this from manifest.json
const HOST_CLASS = 'clawd_pet.ClawdHost';
const DEX_KEY = 'clawd_host_dex';
const CFG_DIR = '/sdcard/Download/Operit/plugins/clawd_pet';
const LEGACY_DIR = '/sdcard/Download/Operit/plugins/com.clawd.desk';   // 改名前的配置目录
const TICK_MS = 250;

// 旧版 SVG 皮肤已移除，只保留像素皮肤（sprites/ 下的序列帧）
// ===== 像素皮肤（sprites/ 下的 neo_ 序列帧）=====
// 状态名 → 素材名；数组 = 每次随机挑一个；edge_xxx = 贴边时 xxx 用的版本
const NEO_MAP = {
  idle: 'ai_idle', drag: 'ai_drag', look: 'ai_look', think: 'ai_talk', wake: 'ai_wave',
  poke_hit: ['neo_poke', 'neo_poke', 'neo_poke', 'ai_tap'], poke_huh: 'neo_confused', edge_poke_huh: 'neo_edge_confused',
  talk: 'ai_talk', idle_read: 'ai_read', idle_reading: 'ai_read', idle_sweeping: 'ai_walk', idle_carrying: 'ai_wave', idle_outlaw: 'neo_spin', spin: 'neo_spin', walk: 'ai_walk', wave: 'ai_wave', bash_err: 'neo_bash_err', edge_bash_err: 'neo_edge_err',
  yawn: 'ai_sleep', coffee: 'ai_charge', low_battery: 'ai_charge',
  happy: ['neo_happy', 'neo_happy', 'ai_happy', 'neo_done'], love: 'neo_shy', shy: 'neo_shy', dizzy: 'neo_spin', annoyed: 'neo_angry',
  error: ['neo_sad', 'neo_sad', 'ai_error'], notify: 'neo_shock', left: 'neo_poke', right: 'neo_poke', double_jump: 'neo_done',
  sleep: 'neo_sleep_cap', doze: 'neo_sleep_bubble', bubble: 'neo_sleep_bubble', collapse: 'neo_sleep_jelly',
  reading: ['neo_search', 'neo_search', 'ai_search', 'ai_read'], designing: 'neo_paint', headphones: 'neo_listen', wizard: 'neo_jelly_full', jelly: 'neo_jelly_full', drop: ['neo_drop', 'neo_drop', 'neo_drop', 'ai_land'],
  sweeping: 'neo_write_print', carrying: 'neo_write_toast', outlaw: 'neo_bash_hack',
  typing: ['neo_type_kb', 'neo_type_kb', 'neo_type', 'ai_type'], building: ['neo_type', 'neo_type', 'neo_type_kb', 'ai_write', 'ai_type', 'neo_write_toast'],
  debugger: ['neo_type_kb', 'neo_type', 'neo_type_kb', 'ai_type', 'ai_tool', 'neo_bash', 'neo_bash_test', 'neo_bash_npm'], juggling: ['neo_type_kb', 'neo_type_kb', 'neo_type'], ultrathink: ['neo_type_kb', 'neo_type', 'neo_bash_hack'],
  surf: 'neo_surf', toast: 'neo_toast',
  mini_idle: 'neo_edge_idle', mini_crabwalk: 'neo_edge_look', edge_look: 'neo_edge_look', edge_idle: 'neo_edge_idle', mini_peek: 'neo_edge_look', mini_alert: 'neo_edge_shock',
  mini_happy: 'neo_edge_happy', mini_enter: 'neo_dock', mini_sleep: 'neo_edge_sleep_cap',
  mini_enter_sleep: 'neo_edge_sleep', mini_typing: ['neo_edge_type_kb', 'neo_edge_type_kb', 'neo_edge_type'],
  edge_happy: 'neo_edge_happy', edge_wake: 'neo_edge_happy', edge_left: 'neo_edge_happy', edge_right: 'neo_edge_happy',
  edge_love: 'neo_edge_shy', edge_shy: 'neo_edge_shy', edge_dizzy: 'neo_edge_confused', edge_annoyed: 'neo_edge_angry',
  edge_error: ['neo_edge_sad', 'neo_edge_sad', 'neo_edge_err'], edge_notify: 'neo_edge_shock', edge_think: 'neo_edge_think', edge_double_jump: 'neo_edge_done',
  edge_typing: ['neo_edge_type_kb', 'neo_edge_type_kb', 'neo_edge_type'], edge_building: ['neo_edge_type', 'neo_edge_type', 'neo_edge_type_kb', 'neo_edge_toast'],
  edge_debugger: ['neo_edge_type_kb', 'neo_edge_type', 'neo_edge_bash'], edge_ultrathink: ['neo_edge_type_kb', 'neo_edge_type', 'neo_edge_bash'], edge_juggling: ['neo_edge_type_kb', 'neo_edge_type_kb', 'neo_edge_type'],
  edge_reading: 'neo_edge_search', edge_surf: 'neo_edge_search', edge_headphones: 'neo_edge_listen',
  edge_sleep: 'neo_edge_sleep_cap', edge_doze: 'neo_edge_sleep_bubble', edge_bubble: 'neo_edge_sleep_bubble',
  edge_carrying: 'neo_edge_toast', edge_sweeping: 'neo_edge_toast', edge_toast: 'neo_edge_toast',
  fling: 'neo_fling', mini_slide: 'neo_edge'
};
function skinNeo() { return true; }   // 只剩像素皮肤
// All animations in a skin share a logical canvas; absent metadata preserves v1.
const LEGACY_CANVAS = {width:32,height:32,hitFree:[.19,.28,.81,.72],hitEdge:[.53,.28,1,.72],anchorTop:.34,anchorBottom:.68,miniHide:0};
let skinCanvas = LEGACY_CANVAS;
function parseSkinCanvas(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const dim = v => Number.isInteger(v) && v >= 1 && v <= 512;
  if (!dim(c.width) || !dim(c.height) || c.width/c.height > 8 || c.height/c.width > 8) return LEGACY_CANVAS;
  const ratio = (v,d) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : d;
  const rect = (v,d) => Array.isArray(v) && v.length === 4 && v.every(x => ratio(x,-1) >= 0) && v[0]<v[2] && v[1]<v[3] ? v : d;
  const top = ratio(c.anchorTop,.05), bottom = ratio(c.anchorBottom,.95);
  return {width:c.width,height:c.height,hitFree:rect(c.hitFree,[0,0,1,1]),hitEdge:rect(c.hitEdge,[0,0,1,1]),
          anchorTop:top <= bottom ? top : .05,anchorBottom:top <= bottom ? bottom : .95,miniHide:Math.min(.8,ratio(c.miniHide,0))};
}
// Data-only adapters. Injected into main.js by patch_project.py; also testable in Node.
function normalizePetPack(info, id, actionMap) {
  const fail = msg => { throw new Error('petpack: '+msg); };
  const obj = x => x && typeof x==='object' && !Array.isArray(x);
  const own = (o,k) => obj(o) && Object.prototype.hasOwnProperty.call(o,k);
  const int = (v,lo,hi) => Number.isInteger(v)&&v>=lo&&v<=hi;
  const finite = v => typeof v==='number' && Number.isFinite(v);
  if(!/^[a-f0-9]{64}$/.test(id)||!obj(info)||!obj(info.manifest)||!obj(info.images))fail('invalid package');
  const p=info.manifest, images=info.images, tracks=Object.create(null), warnings=[];
  const path = name => {
    if(typeof name!=='string'||!own(images,name))fail('missing image: '+name);
    const im=images[name]; if(!/^img-[1-9][0-9]*\.(png|webp)$/.test(im.file)||!int(im.w,1,4096)||!int(im.h,1,4096))fail('invalid image metadata');
    return {...im,src:id===BUILTIN_WHALE_ID ? '@builtin-whale/'+im.file : 'petpacks/'+id+'/'+im.file};
  };
  let W,H,smooth,body,renderScale=1,states={},reactions={},roam=null;
  function box(b,w,h) {
    if(!obj(b)||![b.x,b.y,b.w,b.h].every(finite)||b.x<0||b.y<0||b.w<=0||b.h<=0||b.x+b.w>w||b.y+b.h>h)fail('invalid box');
    return [b.x,b.y,b.w,b.h];
  }
  function track(im,fw,fh,cols,rect,frames,loop){
    if(!int(fw,1,4096)||!int(fh,1,4096)||!int(cols,1,4096)||cols*fw>im.w||!Array.isArray(frames)||!frames.length||frames.length>512)fail('invalid animation grid');
    const indices=[], ms=[];
    for(const f of frames){if(!obj(f)||!int(f.i,0,Math.floor(im.h/fh)*cols-1)||!finite(f.ms)||f.ms<1||f.ms>600000)fail('invalid frame');indices.push(f.i);ms.push(f.ms);}
    return {src:im.src,frameWidth:fw,frameHeight:fh,cols,rect,indices,ms,loop:loop!==false};
  }
  if(info.format==='dsh'){
    if(p.schema!==1||!obj(p.canvas)||!obj(p.animations)||!obj(p.states)||typeof p.id!=='string'||!p.id)fail('DSH schema 1 required');
    const scale=p.scale===undefined?1:p.scale;
    W=p.canvas.w; H=p.canvas.h; if(!int(W,1,512)||!int(H,1,512)||!int(scale,1,4096))fail('canvas outside supported limits');
    smooth=p.pixelArt===false||scale>1; renderScale=Math.min(scale,Math.max(1,Math.floor(2048/Math.max(W,H)))); body=box(p.contentBox,W,H);
    if(Object.keys(p.animations).length>128)fail('too many animations');
    for(const name of Object.keys(p.animations)){
      const a=p.animations[name]; if(!obj(a)||typeof a.sheet!=='string'||!a.sheet.toLowerCase().endsWith('.png'))fail('invalid DSH animation');
      const r=box(a.box,W,H); if(Math.abs(r[2]*scale-a.frameW)>0.001||Math.abs(r[3]*scale-a.frameH)>0.001)fail('frame dimensions differ from box × scale');
      if(!Array.isArray(a.frames)||a.frames.some(f=>!obj(f)||!Number.isInteger(f.ms)))fail('DSH frame duration must be integer');
      tracks[name]=track(path(a.sheet),a.frameW,a.frameH,a.cols,r,a.frames,a.loop);
    }
    states=p.states; reactions=obj(p.reactions)?p.reactions:{}; roam=obj(p.roam)?p.roam.anim:null;
    if(!Array.isArray(states.idle)||!states.idle.length||!own(tracks,states.idle[0]))fail('idle animation missing');
    if(obj(p.hitBoxes)&&p.hitBoxes.default)body=box(p.hitBoxes.default,W,H);
    // DSH pack motion metadata is normalized below; never use arbitrary manifest keys as JS commands.
  } else if(info.format==='codex'){
    const ver=p.spriteVersionNumber===undefined?1:p.spriteVersionNumber;
    if(ver!==1&&ver!==2)fail('unsupported Codex version');
    if(ver===2&&(own(p,'frame')||own(p,'animations')))fail('V2 custom grid/animations unsupported');
    const im=path(p.spritesheetPath===undefined?'spritesheet.webp':p.spritesheetPath);
    const g=p.frame||{}; W=g.width===undefined?192:g.width;H=g.height===undefined?208:g.height;
    const cols=g.columns===undefined?8:g.columns,rows=g.rows===undefined?(ver===2?11:9):g.rows;
    if(!int(W,1,512)||!int(H,1,512)||!int(cols,1,128)||!int(rows,1,128)||im.w!==W*cols||im.h!==H*rows)fail('Codex atlas dimensions mismatch');
    smooth=true;body=[0,0,W,H];const rect=body.slice();
    const standard=[['idle',[280,110,110,140,140,320]],['running-right',[120,120,120,120,120,120,120,220]],['running-left',[120,120,120,120,120,120,120,220]],['waving',[140,140,140,280]],['jumping',[140,140,140,140,280]],['failed',[140,140,140,140,140,140,140,240]],['waiting',[150,150,150,150,150,260]],['running',[120,120,120,120,120,220]],['review',[150,150,150,150,150,280]]];
    if(!p.animations&&W===192&&H===208&&cols===8&&rows===(ver===2?11:9))standard.forEach(([name,ms],row)=>tracks[name]=track(im,W,H,cols,rect,ms.map((m,i)=>({i:row*cols+i,ms:m})),true));
    else {
      if(!obj(p.animations)||Object.keys(p.animations).length>128)fail('custom grid requires animations');
      const resolve=(name,seen=[])=>{if(own(tracks,name))return tracks[name];if(seen.includes(name)||!own(p.animations,name))fail('invalid animation fallback');const a=p.animations[name];if(!obj(a))fail('invalid custom animation');
        if(!Array.isArray(a.frames)||!a.frames.length){if(typeof a.fallback!=='string')fail('missing frames');return tracks[name]=resolve(a.fallback,seen.concat(name));}
        const fps=a.fps===undefined?8:a.fps;if(!int(fps,1,60))fail('invalid fps');return tracks[name]=track(im,W,H,cols,rect,a.frames.map(i=>({i,ms:1000/fps})),a.loop);};
      Object.keys(p.animations).forEach(n=>resolve(n));
    }
    if(!own(tracks,'idle'))fail('idle animation missing');
    tracks.__sleep={...tracks.idle,indices:[tracks.idle.indices[0]],ms:[1000],loop:true};
    states={idle:['idle'],thinking:['waiting'],working:['running'],juggling:['running'],sweeping:['running'],carrying:['running'],notification:['waiting'],attention:['review'],error:['failed'],sleeping:['__sleep'],waking:['jumping']};
    reactions={tapLeft:'waving',tapRight:'waving',tickle:'jumping',drag:'running-right'};roam='running-right';
    if(ver===2)warnings.push('V2 look-direction rows not used');
  } else fail('unknown format');
  if(W/H>8||H/W>8)fail('canvas aspect ratio exceeds 8:1');
  Object.keys(tracks).forEach(name=>{tracks[name]={...tracks[name],animation:name};});
  const get = name => own(tracks,name)?tracks[name]:null;
  const state = name => (Array.isArray(states[name])?states[name]:[]).map(get).filter(Boolean);
  const idle=state('idle');if(!idle.length)fail('idle missing');
  const groups={thinking:'think talk reading headphones wizard ultrathink',working:'typing building debugger designing outlaw surf toast',juggling:'juggling',sweeping:'sweeping idle_sweeping',carrying:'carrying idle_carrying',notification:'notify mini_alert',attention:'happy double_jump love shy wave mini_happy',error:'error bash_err annoyed dizzy',sleeping:'sleep doze bubble collapse yawn mini_sleep mini_enter_sleep',waking:'wake mini_enter'};
  const names={};Object.keys(groups).forEach(k=>groups[k].split(' ').forEach(n=>names[n]=k));
  const out=Object.create(null);
  for(const key of Object.keys(actionMap)){
    const base=key.replace(/^edge_/,'');let a=[];
    if(['drag','drop','fling'].includes(base))a=[get(reactions.drag)].filter(Boolean);
    else if(['poke_hit','poke_huh','left','right'].includes(base))a=[get(base==='right'?reactions.tapRight:reactions.tapLeft)].filter(Boolean);
    else if(['walk','mini_crabwalk','mini_slide'].includes(base))a=[get(roam)].filter(Boolean);
    else if(base==='wave')a=[get(reactions.tapRight)].filter(Boolean);
    else if(base==='double_jump')a=[get(reactions.tickle)].filter(Boolean);
    if(!a.length)a=state(names[base]|| (base==='mini_typing'?'working':base==='mini_peek'?'thinking':'idle'));
    if(!a.length&&names[base]==='juggling')a=state('working');
    out[key]=a.length?a:idle;
  }
  // Direct DSH semantic mapping. The legacy alias table is only for manual
  // Clawd reactions, never for interpreting an Agent event.
  let motion=null;
  if(info.format==='dsh'){
    const aliases={idle:'idle',think:'thinking',typing:'working',happy:'attention',error:'error',
      notify:'notification',sweeping:'sweeping',carrying:'carrying',juggling:'juggling',
      sleep:'sleeping',wake:'waking',mini_idle:'idle',mini_sleep:'sleeping',mini_typing:'working',
      mini_peek:'thinking',mini_happy:'attention',mini_alert:'notification'};
    const stateAnims={};
    Object.keys(states).forEach(k=>{
      const a=state(k);if(a.length)stateAnims[k]=a[0].animation;
    });
    Object.keys(aliases).forEach(k=>{
      const a=state(aliases[k]);
      if(a.length){out[k]=[a[0]];if(own(actionMap,'edge_'+k))out['edge_'+k]=out[k];}
    });
    const duration=v=>int(v,1,600000)?v:null;
    const times=(o,keys)=>{const m={};if(obj(o))keys.forEach(k=>{const n=duration(o[k]);if(n!==null)m[k]=n;});return m;};
    const t=obj(p.timings)?p.timings:{}, keys=['idle','thinking','working','attention','error','notification','sweeping','carrying','juggling','sleeping','waking'];
    const tiers={working:[],juggling:[]};
    for(const k of Object.keys(tiers)){
      const src=obj(p.tiers)&&Array.isArray(p.tiers[k])?p.tiers[k]:[];
      src.slice(0,32).forEach((v,i)=>{
        if(!obj(v)||!int(v.min,1,1000)||!get(v.anim))return;
        const alias='pack_'+k+'_tier_'+i;out[alias]=[get(v.anim)];
        tiers[k].push({min:v.min,alias,animation:v.anim});
      });
      tiers[k].sort((a,b)=>b.min-a.min);
    }
    const ip=obj(p.idlePool)?p.idlePool:{}, every=obj(ip.everyMs)?ip.everyMs:{};
    const pool=[];
    (Array.isArray(ip.anims)?ip.anims:[]).slice(0,64).forEach((v,i)=>{
      if(!obj(v)||!get(v.anim)||!duration(v.ms)||!finite(v.weight)||v.weight<=0||v.weight>10000)return;
      const alias='pack_idle_'+i;out[alias]=[get(v.anim)];pool.push({alias,animation:v.anim,ms:v.ms,weight:v.weight});
    });
    const mean=duration(every.mean)||120000, min=duration(every.min)||45000, max=Math.max(min,duration(every.max)||300000);
    const bonus=[], att=obj(p.bonus)&&obj(p.bonus.attention)?p.bonus.attention:{};
    (Array.isArray(att.anims)?att.anims:[]).slice(0,16).forEach((n,i)=>{
      if(!get(n))return;const alias='pack_attention_bonus_'+i;out[alias]=[get(n)];
      bonus.push({alias,animation:n,ms:get(n).ms.reduce((a,b)=>a+b,0)});
    });
    motion={stateAnims,tiers,minDisplay:times(t.minDisplay,keys),autoReturn:times(t.autoReturn,keys),
      wakeMs:duration(t.wakeMs)||1500,idlePool:{anims:pool,everyMs:{mean,min,max}},
      attentionBonus:{anims:bonus,chance:finite(att.chance)?Math.max(0,Math.min(1,att.chance)):0}};
  }
  const [x,y,w,h]=body; const hit=[x/W,y/H,(x+w)/W,(y+h)/H];
  if(!p.author||!p.license||!p.source)warnings.push('Attribution metadata incomplete; do not infer redistribution rights');
  // 嗂台台词 / 对话标题 / 自称 / 标记 emoji：包里写了就用，没写或不合规就退回插件默认值
  const sp=obj(p.speech)?p.speech:{}, speech={};
  const clip=(v,n)=>{const a=Array.from(v);return a.length>n?a.slice(0,n).join(''):v;};
  const takeLines=key=>{
    if(!own(sp,key))return;
    const arr=Array.isArray(sp[key])?sp[key].filter(x=>typeof x==='string'&&x.trim()).map(x=>clip(x.trim(),80)).slice(0,20):[];
    if(arr.length)speech[key]=arr; else warnings.push('speech.'+key+' ignored');
  };
  const takeStr=(key,cap)=>{
    if(!own(sp,key))return;
    if(typeof sp[key]==='string'&&sp[key].trim())speech[key]=clip(sp[key].trim(),cap);
    else warnings.push('speech.'+key+' ignored');
  };
  takeLines('poke');takeLines('rapid');
  takeStr('chatTitle',40);takeStr('self',20);takeStr('emoji',4);
  return {canvas:{width:W,height:H,hitFree:hit,hitEdge:hit,anchorTop:y/H,anchorBottom:(y+h)/H,miniHide:0.15,smooth,renderScale},spr:out,meta:{id:String(p.id||''),name:String(p.name||p.displayName||p.id||id),author:p.author||'',license:p.license||'',source:p.source||'',format:info.format,speech:speech,motion:motion,warnings}};
}

// Installed packages are separate from shipped sprites and survive plugin updates.
const BUILTIN_WHALE_ID = '0'.repeat(64);
// Replaced by tools/bundle-whale.py in the build staging directory.
const BUILTIN_WHALE = null; // __BUILTIN_WHALE__
const BUILTIN_WHALE_ATLAS = ''; // __BUILTIN_WHALE_ATLAS__
function builtinWhale() {
  if (!BUILTIN_WHALE || !BUILTIN_WHALE_ATLAS) return null;
  return normalizePetPack(BUILTIN_WHALE,BUILTIN_WHALE_ID,NEO_MAP);
}
let petPackError = '', activePackMeta = null;
async function readPackText(path) {
  const r=await Tools.Files.read(path);
  if(r && r.success===false) throw new Error(String(r.error||r.message||'read failed'));
  const raw=typeof r==='string'?r:(r&&r.content)||'';
  if(!raw) throw new Error('Empty or missing file: '+path);
  return raw;
}
async function readPetPack(id) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid pack ID');
  const raw = await readPackText(CFG_DIR+'/petpacks/'+id+'/package.json');
  return normalizePetPack(JSON.parse(raw),id,NEO_MAP);
}
// Do not report a persisted selection when PR #1 blocked or failed the write.
async function persistPackChoice(id, imported) {
  const prev=settings.pet;
  const next=Object.assign({},prev,{packId:id});
  if(imported)next.lastImportedPack=id;
  settings.pet=next;
  try {
    if(await saveSettings() !== true) throw new Error('Pet selection not saved: '+settingsSaved);
  } catch(e) {settings.pet=prev;petPackError=String(e);throw e;}
}
async function importInbox(force) {
  if (!hostReady) throw new Error('Native host not ready');
  if(stateBlocked(settingsState))throw new Error('Settings unavailable: '+settingsState);
  const id = String(Host.callStatic('preparePetPack', CFG_DIR) || '');
  if (!id) return null;
  if (!force && settings.pet.lastImportedPack === id) return null;
  const pack = await readPetPack(id);
  await persistPackChoice(id,true); petPackError='';
  await hideGallery();   // 新解出来的宠物包图片同样别进相册
  return pack.meta;
}
async function selectPetPack(id) {
  if (id === 'default') id = 'clawd';
  if (id === 'whale') {
    if (!builtinWhale()) throw new Error('未打包内置宠物素材');
  } else if (id !== 'clawd') await readPetPack(id);
  await persistPackChoice(id,false); petPackError='';
}
async function checkPackInbox() {
  try { await importInbox(false); } catch(e) {petPackError=String(e);}
  try {
    const request=(await readPackText(CFG_DIR+'/pet-select.txt')).trim();
    if(request){await selectPetPack(request); await Tools.Files.deleteFile(CFG_DIR+'/pet-select.txt');}
  } catch(e) {if(!NOT_EXIST_RE.test(String(e))&&!String(e).includes('Empty or missing file:'))petPackError=String(e);}
}
async function refreshPetPack() {
  if (settings.pet.visible===false) { await buildSpr(); return {ok:true}; }
  if (!hostReady) return {ok:false,error:'Native host not ready'};
  try {
    const html=await buildPetHtml(); pushConfig();
    if(!html)throw new Error('Empty pet HTML');
    Host.callStatic('setPetHtml',ctx,html,'file://'+CFG_DIR+'/');
    setTimeout(resyncPet,600);
    if(settings.pet.packId!=='clawd' && sprSrc!==(settings.pet.packId==='whale'?'builtin-whale':'petpack'))return {ok:false,error:petPackError||'Selected pack could not load; using default sprites'};
    return {ok:true};
  } catch(e) {petPackError=String(e);return {ok:false,error:petPackError};}
}

const SPR_DATA = {"ai_charge":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAA30lEQVR42u3WMQqDMBiG4dzDocfyFq519gCOzl7ItdB7lK4WlV9CiFrBP2ryPhA6pPTL10SMMQAAAABwuO+r7OlPefqnWF4G/XkC6E95+gP39H7m/Z5Bflz5bAAHYPrhLHsshtpz5MeVb+wA3yLcOc38qqq9I1R+Uv2l4Kdt5rJrC3C/q5VfdsU4hsLDsNcQIv8q/WVo9fe+e2QB8ue7G3Dku2gtf+kAhMyXNZyZ7x4AlbvA3gOgeQnaegJD5G8dgNj6X2oDzr6Fp9h/XoT9+e8c+XHkAwAAAAAAAABu6Qcc93rnOtczvQAAAABJRU5ErkJggg==","ai_drag":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAAtklEQVR42u3W0Q2CMBQF0O7Bh2M5iq7mKA7iN4ZEDRgFxZZH8ZyE+IH2vtIbNSUAAACAm/Nh33bX3M8dT5c2Mj96/7XnPxaac3WHn6sAv8wQmR/5/LMXoGl2k4HP74nMz13A2vZf5BtgbIhX9+TXnT8Y5JsGlvgvIj8uPy3+2yN/VfkOQAEcgAI4gP8twH2I/uun97aQ3193LH+JGaKevwIowPvFiwavYI6pdbe+fwAAAAAAoE5Xerb6j+PxbEMAAAAASUVORK5CYII=","ai_error":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAAz0lEQVR42u3XwQ2CMBQGYPbg4DoOYOIoupqjmHD04AKeIRy4GINBKa+l35f0pCn/kz9FmgYAAGBVz9OxH1et10+l6x79uBSgwgJMN7+IEihA+gIUcxrgP4ATYGPX2+v/2e+Xc79kpRomKkcO8/+SYbz5qxWgbQ9fLzp9J2UBInLkMH9ohvfN5y68xQmwdY4c5g/N4ASo9ARY+tzJ5Rm8Vo4c5g/NoACVF8BbQNlvAc2efgAFCM4wbfpp87nP9pIjh/lDMyhA5QUAAAAAAKBUA/NS3/B2C/lCAAAAAElFTkSuQmCC","ai_happy":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAABHUlEQVR42u3ZUQqCQBQFUPfhR8tqKbWSvltV0D6i30JIGGQCddQZnXMgCixf6n1vpJoGAAAAAKr3vJw/3WOrz61R//24flxJJulD0wdp7mOpBkiprwFM4CoboDuG/jjC13taATXAxgGMhSbcX9ue/taKbUudwGNqbFl/6wGgATJdgGFowoDFgjbcNtzP1BAuVV8DHKwB5kzAJRrgdb+Nvujde1MCGGualPp7PP+7n8Rr1J87Afd4/LEVwPnPuPLk/gK5JmBJAXT+C2iAsUugAKp/pPxZAn/fIXweu+0I9au9BQuXtSlL4NInQgPU2QDZ81fSz2C5A1jCDxG1NWAx+TOBqfkWrPEHCLmbL3v+TGBqvgUEAAAAAAAAACjcF4vVXeqqhECLAAAAAElFTkSuQmCC","ai_idle":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAAAqklEQVR42u3ZywmFMBQEUPvIwrIsxVqtRnERcOEHQYhkzgFXgQx4hwvvOQwAAAAAAAAAAAAAQM+WeVrfPL3lm7/5K0BwAeTLj16A9eJSxsvQ41mv+ekF9P4tgOgFIL9d/n7/U3499/4bbZ6vN1Hr/PQCmL8FEF0A+fItwODfQApg/ubvTxD58n0GrRefBdyd9ZCvAOZvAQQXQL789HwAAAAAAAAAAAAA4Dc2ik7w2YGe5PcAAAAASUVORK5CYII=","ai_land":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAAxUlEQVR42u3XSwqDMBQF0OzDQZfVpXStBYfdh8WBIKL9aL56DjgKJvreVZIQAAAAAIAQno/7MF657qPSAOy9VFAAijyHziUqfNfdNou+NiYAJynAvMFrjV6OpXr/XwMoACddv0gAatgAXTUAVexBagnAmPBvX0DqX/ClA/BPA2Itbheeef2+fw2xir98mPncLZ7Dp/nW5v001lwAp0bFDMCe5td2DCoZgOzrx/gTHPnyl/ccCcDR8NV0EioZQAAAAAAAmvQG859y2db403sAAAAASUVORK5CYII=","ai_look":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAAAmklEQVR42u3YQQqAIBBAUe/homN5lM7aaWwVuAkUMkvfg2jh4gcTQxQCAAAAAAAAAAAAADCzY0+55dLX15+nbwD6+hZAyjFut9HyrEe/tq3f7wUcOf+WZ9C3APQtAP23Pz2e/hTR19cf1zcAff2VF4CfIPr6+gagr7/yArgeorzXnunr6/+/bwD6+isvAAAAAAAAAAAAAADgK07HaRtIf6SrvQAAAABJRU5ErkJggg==","ai_read":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAArUlEQVR42u3UQQrCMBAF0NyjC4/lUdz3AN7PC7jqHZQiig0pJGBGjO/B0EULfzqZNiUAAAAAAHi4nI63lpI/Vr4DsAAO4O8XYJoOu4H5vV4DqO2h5wHU9DDM/Ftf/NObWJuzd6/Hlxd5EN+ef3EAy3ItVsQCyI/NLzayhs3zeVN5Az1/wfLj81PrBsofK//VxHrNN/DZwPsz8sfL3zRQqsgByI/PBwAAAADgJ90Bnt9EZDMG58gAAAAASUVORK5CYII=","ai_search":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAAwElEQVR42u3WsQ3CMBAF0OyRgrEYBWoGYB9GYRDqoCAFUYBEJOAb33uSRZHi/M+XmGEAAIBPOxyO07zkLxp+f7rcVqIJ6ean88d7kGxAK81PvwDpHsQmsInw4Tcw3oP03dfCFVD2P8h5t53mlQ6fqt1d/iXQ2qV+H/XvGxjHzctiz571dgBV8zfVgDV7kD80gd+6U9MDUC6/u9fd7wAqD0CLn0D1DYD6vx6AZROPv+8+U7+P+g6g+gAAAAAAAPCPrjXiRsCcuFyeAAAAAElFTkSuQmCC","ai_sleep":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAAkElEQVR42u3VsQmAMBAFUPewcCxHcVbB0j0ULCSNoBBQ89+DYJHi5N8l6ToAAKCeZVm3ckkkNHzNDw4/svlfOX1faH70E/B2872/rj6cPqhgnsbtyWqtfnwABkADDEB6A/p+ONZVzXK/tfqxATwdvNqD+Hb9+AAMQHoAnkABqC+A8x/K7929VuoDAAAAAPBLO5Moujf8oOnAAAAAAElFTkSuQmCC","ai_talk":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAApElEQVR42u3WwQmEMBAFUPvwYFlbirXagCd7cBERgyiurBKcvAfBQyA/ZMaQqgIAgH8MQz+eDflx8xVAA8whdd1kPYAlf28fOfLTfUTO9we6ARSg+AbI/QiV/5Cu/YxXhvxY+QqgAeaFpxflUWg6Jz9WvgIk6+/tYTsXJv/q1XP3VSQ/b74ClN4AHkHyHYD8dRPp99c5+THyFaD0BgAAAAAA4I2+iDkiqYgvW6wAAAAASUVORK5CYII=","ai_tap":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAAjUlEQVR42u3XMQqAIBQG4O7h0LE6Sp006CKtNUTQEqQZVn4fSIPDb8+HaNMAAAAAAMBm6rslZsj/V74N+EH+PA5LlgWE0J4G73NPFkB+Wr4G+PAGFPv/2KMn91F4N//uOnLmpzRA6fprgNobwCXsHZcwrwD5ZV8B+yKO36tzOYsgPz1fA8gHAAAAAKA+K3kFvOXHUz+hAAAAAElFTkSuQmCC","ai_tool":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAA1ElEQVR42u3ZQQqDMBAF0N7DRY/Vo7RrD9DjFXqRbi1dCEEoGBOJTt6D4ELoZOI3WrxcAAAAqhjH55Qe6TAA87Aane8CCAC9ed9v029YiWAXNHe0qt+6/2j1QwSg5JEUIQBFj+T0x4fh+rfw8tweC5BTP/03EiUALfrPnsBRFqD2DrC2dpj+z7b1710/Z/FrzKN1/wKwsX6YAHgL3l4/3XI/r8d05v4FoCAApRf/EAGYJ5Ee157rsf4e30Ja9y8AK+rPd/vya2itXaBpAAAAAAAAOKMvHdPlVfkLHegAAAAASUVORK5CYII=","ai_type":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAAtklEQVR42u3WQQqCQBQGYO/hotu4btdRau0BOl7QRdpOiAgRuhibZpjx++AxmOTvmx5a1wEAAAAAwOx5vYSYkt9Wvh/AAMTdQOobqSW3+QHo+9Nm6Nq5Uvn/2vjc+aX7L74Be/NLD2Cq/OL91/bob+1VULx/78Bj/wcyAEccgGE4h3G8h2ldLrgc712n2pOfas2d/71vNfXfLV/4rNfjFtY+j6lf8lNUrvytvaqlfwAAAAAAmvIGseC1rGwVAG0AAAAASUVORK5CYII=","ai_walk":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAAj0lEQVR42u3XywmAMBAFwPThwbIsxVqtRg8iCKIYFPLZGRAPC0nebg6aEgAAAAAA7JZ5WnMe+TXA/j1dwGPhYRhvNz3Xeh1AuPxPIUs0oJX9/z5Hsfy5N6+3BkTP/7kRrQ+glsGXPkeK3gAXwFd47L+A4xDn99taLw2Inv8SNrfW8gBK5q4lPwAAAAAATdoAq45t1UCQKigAAAAASUVORK5CYII=","ai_wave":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAAl0lEQVR42u3WwQ1AMAAFUHs4GMsoNnG2lj3ciUMTkUpI2hR9L2kcKn7pD5oGAAAAAL5sHvp1H55EpRtQe362G3o65JfJVwAFyFOAtu0uQ2NzpfLdf4YHEAJiizjPyS+bn6wI4ULLNN5+/eznpm6+/Gf5yQvg21tn/mt+QuQrgPySBQiLOB7vzsn/R74NqL0AAAAAAAB80QZqW6btVFZLGgAAAABJRU5ErkJggg==","ai_write":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAAuUlEQVR42u3YwQnCMBiA0e7Rg2M5ip47gOMJLuCpZ69qkEIMaaXQVG3eg+ChwleavxFsGgAAAAAAeLkc9vc5S39bfRtgAGyAAXiutt2NRuNr+hvpT0Vy127n46KTOLe/9JtQez979PT9NbvSzS/xAKb6JY7C2vvZG8nF0+kr+RsYel13elvDAxiGUL/wDXyawG/04xNIv9B/AeFz7Abi76zdDyfQmv307auh/9MDoF++DwAAAADAX3oAqepLYNi/3K0AAAAASUVORK5CYII=","neo_angry":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAABI0lEQVR4nO3XsQ2CQBTGcTSWDmBhSeIK1FYOYGJj6Q46gu5gSWPiAFbUrGBCaeEA9lhBLmrOOzh9cPf/NWqQe+/DFw6jCAAAoIOK4lZKni9NND8XP+z8TtyXi1J9tVEUt7LNRVTPb1Lfha7nH/66gcf+WH+W+hGa1g89v9MJ7KMQ8o90B+N4Omiz+Hi3qd9X0zc5X1qtaUOt2aR+6PmdNtHHPTiE+kbTcN2urJqfHU4/mTKpPnzOr30IVM3T3Ml32pLqw9f8xgOQrRPtwvM0j7J1Yly4Kak+fM1vdQfQLfytMVek+vA1v3aPsN1zXkntwa76CCG/8R0AfuJfQIfr/qMP7gAwU03fpynUHfOlj9DzvxWxPUZ9P+oDAAAAAAAAAHrnCc+cZU11pl2LAAAAAElFTkSuQmCC","neo_bash":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASAAAAAgCAYAAACy9KU0AAACpElEQVR4nO2aPW7UQBSA36KIihOwSDSRonACpBSW9hIREjSIkj4cgfSUiIZtcgYkJBeR9gSgiDRILCegolmqWXnNrO358cyz5/ukKBuPx997tt+z185CAEAFy+XTXSrXdvtzocF/0lx4f/9rlAAe//0gvx++lUfv3sif9x9FROT09Ml/OwA//pL9hlefvsnn188Gb991/djbC/Ef7IQSOzB+/Br9fUXdHDefXRqBFv8D22Bd3x78/ePLi/1PCtr+Y+uY9WLH5+pvzwmNJ9QfGk9svyu2uWP6hvhTx2MK2kaz4NvLYpHKb21AVXUR9YC60uev61upqgtV/pjxhPrNXN9jqM0/tq/P3yZFPK4F3dUwNPutDUhEdxNKEZurP3Y8IX5TDCFNUZM/ha/LP2QsZjx9xe/6dUez/2gDGvsuo48+/9ix4dflT30u5sx/SGE31zGfYzWklP4T20Ltzad5ZcRvx1ylfWLU5o/hc4klV/62B8NdmIfGrvM0+XkLhh+/Er+Nu6vLnYjI2fWNU5H7zkvtDwoudgfGjx//IaaQfYnVgMbyW7+CDSXXgcePH/88GNyAXDthaOfVBvnnzb90v2G13sjXl8+dx7T6ne+Acu2A0k+A0vPXQur8zXG8u7rcme3bPO2xWMd/bP/R1/BaWa03XmNzofT8S2V5Xu2L3tbkmmPL82oyfucG1NXh5371EyH/nPmv1pveBjx2E86V//Z7Pcq6uf29t0m5n8L7xpHLqyWOueRfut83jqk8Awt6C5YC3xMg1v9B5Kb0/GHeDD45S70C+8ZB/tO4Ak/Fb2I4u75ZmN9DxzT71d8BNZ/C+8ybOqXnD7DHFIGtGLrG8OPHDzYm9xoeAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAKBA/gEr9bGAU62abQAAAABJRU5ErkJggg==","neo_bash_err":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAACkElEQVR4nO2av0ocURSHzwZJY54gK9gYgrWNYiEsiI8QApYp02cfYe1ThqRZCD6CCMIW4jbWEmITiHmC2KTZFMmVyeTOzJ25/73fB8vucHbmd869Z357nasIABTLqHpwe/t95UPk+a/38uPpW3k2fSM/Zx9ERGRra2PUcVpwYtePftn6MfgnifF408sA6Li7+5bcBMSuH/2y9WP0/5ruhMXiUg4O9gcLfj1//fD5xeFn4/NsNLv5m4ehxvXetuxc3TQe+wb98vRj9P+TpkQWi8vGS6lY9V29XODqOgA5cr23HUxLawAiZibgy7FiGxBATHaublpNQMVcGEWjAXTd4PWYazOIaUAi8t9yL+TyE33020xAxVzkpDUA3zeXCbENqD74IZdl6KPfdoOrmIucktoFUPpdN389ro77GFeKT4HRR18kzANHpW+1F6kS1hVjc70QuMjZdf3ol62fW/9HZzzeXIUcNICUcNH/xi7w5d2rXkIvT07zd5gKNvVPz+5Xs6N16/GINQepzH3p9ftA+49AbUzmS7k43u0dsyXXSZie3TtdoZiMse47tiY0VNc1pdbv6weocRswVSbz5aDYY+HieLdzDHTNH0PXlbZtHo+p/r506fc2gDaH8+3+sZnMlw8v09jsaH3kYvlf1emaAx9GOETXR/OXXr9rOhuz79KjTu5/h6VQf6wcbHU/TT6KyB8TtLlO6fWrXKoGUzejesy05t7PAEIzdBLUeak8CygRlyufHHH94LfP6tu0/5PfBUjhF3hIHj6MJ5c5YBfAXf2++z/5FYAqIJUmBAhJUv2vktAl0xZDP/8cUqg9Zh4p1O8jh+y2AQEAAAAAAAAAAAAAAAAAAAAAAAAAAAAACuc3NOSw0ttfMi4AAAAASUVORK5CYII=","neo_bash_hack":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAABzUlEQVR4nO2Zv0oDQRDGJyJWPoEnpAkIeQLBIuBLpDFNsLTXR9DeUtIkjS8hpBDyBAEhjWB8AiubWK2ee3P753bvdrP7/ZqwN7M3881McnuECGRNr7zYbD52bQQ5+X6kz6MbOr67pq/7JyIiGgxOe5ptnZOj/n9JFEW/lQJwbLfvlQKEbkCO+msHYDJb03w6JNO1jM6fK0DoBuSo/4AzTmbryno+Hf5el+3cfht/0xxUa9v9rrHL+rj9sn6Vf9McXPYL2AFQTbaJ3dVfN0BNxNs0QM7XNn9XdAPkc/jZAYgN24Z03bCusdWv8lc+AsSnmD5xI90k2vrHhpyvrh4ysl3nH5Ko3gLqDmHlwZF/yrmicvZYD2F18VWHSFv9nL+I7/QuKhLmxLjcrwt85Jy7/uAURX/XZdFiw4d+4yl4ux1bBTp7eN7/CSuRqv7D0AmYkmoDTGlLv/EAXC5WRES0XL7SaHRRsdddT4VU9Vs9AkQRBC9X50T0V5zydd/fQPGsM22A70NOqvq1TrY/PTK+ChGqAanrj34AEL/d+NozgLhBroew1PVH/xaQegN0RKVfJMElo7Ihfrzx9+LfQAAAAAAAAAAAAAAAAAAANOYHJXraP+2aRG4AAAAASUVORK5CYII=","neo_bash_npm":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAAAgCAYAAAALxXRVAAACs0lEQVR4nO2ZsWrcQBCG54Jx5SZtLuAiNsZ+goALwUGewQSSxrh07zxC3Kc0aXwQ/AyBgArDPUGMsVMEcmnduHJzLpw55MtKu7Na7ay0/9fcnWalf2f1z65uNSIAEmE83lzE0prPf49S0F+rHry9/dNJB149fKG/68e08emI7j+fERHR1tbr/wZAW1+b3PNnPn79SeeHe521T0n/WQEWxb7XRdz49k+kXkNbX7sAcs+fOT/cs5raFA9ViDH1nw0CL8FleRnUDDff3y+/b797MkLTI8CqflleBusLXzeVRxCTfu75M3WG5uPVTyISmT8V/TVTsCj2G4uQDcHxut/VYxJM+iEmBFcjxygAW5vVPpz9einSMZmhL/kTyVcTl1VLQix9YwES2YtwNW5rLyX09dpq1xWAZMAlRu5L/hKO3tw5tbMZOXSxaeq/qAtIb37oFUvLfAybUIuc83cxdrUNfw9VkDH1jSugz80PaRaTfmwzaBaASdt19Vi2bzleGvmb/pc1wf/ZpOelpG/chIlBypsAuW+CaOVv4vrkYEFEtHN6ITK573mx9Vt1LvQMpK2vXQBScsifjexLqALsSr92E8YFrcLrSl/7EUhK7vkPAecClM4EbWee1PRNxDRe7vkzk+mMfnx4K46lqi9eAbUHQIsUCyAmWvnzda5PDhbsL5PPVmN90a99DZEqk+nMKwb6zXi3WJreNMlXY+Pdojf64gJsWuGGuvpV0ZwAJtOZVT9GH3xibZlflZ201da3PoL67gKF3gZmXCeAUPraVPO3TXBDzH/otNoFzQFMAHnn3zXOg6O9CaGlr/0eyrcfQ8uf+7JzejHiT9dYyvpYAS1Ud8F8zus7ueefFHwTTDejKQZ96AMzvXsNAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACWPAIEtcUFifVKaQAAAABJRU5ErkJggg==","neo_bash_test":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAAAgCAYAAAALxXRVAAAClElEQVR4nO2Zv0rsQBTGz17Eyie4K9go4n0CYYuA4DOIoM3F0l4f4dpbio3Css8gCFsIPoEi2gh3fQIrm7XxrMk4yfxJJmeS+X6NJjOTLyf5zpzszIAAiIThcG3eltZs9jqIQX8pf/Ll5X+QG/j9cU5vy8e0cnpE7/8uiIhofX31xwOQ1pcm9fhDcXj5QFd//0SpX0jALBsFvI3xl0i5hrS+dAKkHr+KalzTcdVYU38p/UICMtPp3Q8z6M6p7UTfJsr3f77ZX/Tb2B2XXkNaXzoBpOlL/Gz0vOHbrIIu+r90F8iy0cLQRN/m1p3j/7NsVDC/2scFaf1YOLx8qDzuK6a4fZ4DJ0Rs+toEJComARu7zOBqwqj9fZDWJ0rH8GWEMKINavUwHZvGx6xfmoCmT758xeHjJiuOtL4kqVa+PKp5TcdV4/OJE5u+9W9ANjgbX1d9dAnhU4Wk9aVXzVxn3Kaps/hQB93WQBW8beA6Lib9wsAU92HK9EMbvmvxN52EtqZ9OtmbExFtnk2cTO47rm39WjfX9AwkrS+dAK6kED8b2ZemEjCUvvYT1BapxAulL/0J5Erq8fcB6wR0nQnqzjyx6eto03ipx8/sXN/T7cG2c1us+s4VsG8PwJYYE6BNpOLn6zyd7M35/eres9rWFf3SbQgQJzvX915tXWe4lS1Mr5tk823Drawz+s4JWFVhQle/GPRTTQBGKv7Z4zRIX2l94yeo7ypQ08vAUvrSqPHbTkB9ib/v1FoFTYHUEyD1+ENj/XCkFyGk9KX3oXzvo2/x871snk0G/Ne2LWZ9VEAD+VUwn3FdJ/X4o4Jfgu5lVLVBH/pAD7YhAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAALrLJ/1s8OmiMj0hAAAAAElFTkSuQmCC","neo_confused":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAABFklEQVR4nO3YsQ3CMBCF4YCoWASJCahZgoY9yAiwBw1LUDNBJBZJG6pIgFDwBZvn+P6vdfHunNixU1UAytY2ddc2daeuQ8V7/3LKB/Ccq6yB/nULUJqfwwNQ5tO/tn91/gv1LqDKzqEGa3aKXVP9DKT5rpufWH6KXTPX/uf/LkRluT7O1DUoWfr3PldFUu9AamP69z5nUXmfzCn2H7Nmdf/qfACYFg+7ZvBl537YmSZjdbpEvUiRT36KfDd/gRDP9nwbNZYj0wJQN05+OS9eLhbqAgCLfqFf95vB8VBfz0nWs9e7X8+C5JOfMp87AFzjLxD5rvP5AgCh+lX4aTUOjZFPfq75fAEAAAAAAAAAAAAAAACAMjwAX5lFvQDOgMYAAAAASUVORK5CYII=","neo_dock":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAABYElEQVR4nO3awQ2CMBTG8WIYw6MJK3h2CS7uwQzs4YUlPLsCCUf3wJNJQ9C2Yvte6f+XEKMU3wdpCzUaAwAAAAAAAGCDaXrOJdcHgDJJz77S9bM3du08dm3wRfz1uBQ1UmRDXurlTHE6HSv7vWSH0ZwN+1AvO9Way+1h7tfz5jahNGfz5RqkTT84zzGn+qGTUqzz981x8Gl0v57N5fb4uF+yg2nOZmfw+Wyv9TX7OACafqjeo9PViexOaB8Xi+ZsrgzGpB+Uqeu7JqRUfHIcpuk529taY5+LFeOCas4WYtnhXHetvdXXzGsNIEVzthBrAzD1HSB2ffuZ23VHjik0Rx01TcGkf6GSrp8Lr0Uw4CK1vtqaw7kGeH+Z/Wpva23+RXM2F+kOIV0/F6wB8FdNP1Rj1872q73/2z6JHEGPQN8CS882mrMBAEoj/Y9M6foAUCbp2Ve6PgAAAAAAAABAhRfj8T10cREQsQAAAABJRU5ErkJggg==","neo_done":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAACjUlEQVR4nO2bMU4jQRBFC4tod2+ARIrYA6DNkEj2CE4INt4L2EeACzg2EomPQIJEhvYAIEdIRnsDQ7i9gTWmGdpMd1d1V83oP2lkS93jKvVU//qesYlANuv5zK3nM6edB8hnXzuBPjM6WWmnAJj0egM06vvt1+89jfj//hxqhAWC9HoDaCrw68PUEa227798v6i+CbUFYAiY2wApxaSpwBbUHxaMT2+VY6PAb5RS4OVk7IiIji4X289vxw7lEDpPGu0OMIT4rA6guQA5Cryez1xurk1BExE9Xz11zimNBQum3YEk4rM2QI0F2K3A72O3iyB0XmzxczZKLSxYMO0cJOKzLnKNDsBVVa4Facc/u76n2/MfwbmhMan41ixYLQtaOn52B7DQgmvQFNByMnZNgYcKvT3WLrzpzYu7+Pk1e42sWbAhqD8R0YiTgH/U4uz6PmuMy8Hx6bboQx3AHzs4Pv0wnlL805sX00+XXx+mbnSyIv/Y1ZWsx89SpJgWLA1XgSXip8yXiq9twXbl0UVf1j/aAqW2YO4CtC3DRoE37+MUeMEJbwYpCzZkm8oh2wKVpm0Z/j7eRZ/bnluzPZeCa8Gkil/LgpaKn7wBtBcgB4mL3yiq/+ofoTmScARACr/LpIxZjp90FyilBfcVWIX3NLY21YIuJyRyG7Z0/M7k/ARilcWfK6mGy8nYHV0u9prX2DErSD2JjkHry690HqXjR3cACy2473AeGPqbu6YA+F/Cc86zHr9zA9RcgC6F/Mxjl/TfABDR2yYIbYbPxixh+SGT9b9Xal//EvHN3gYtBefnCKWp8QM8ywIADIFCAUCIITyIAwAAUBN0DgCYWL+zBAAAAAAAAAAAAABAef4Dhyw9YArG5o8AAAAASUVORK5CYII=","neo_drop":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAABvklEQVR4nO3aMW6DMBSAYahyDEakXCFzLsGSW3TgDJyhaxYukTlXQGLkGhUdKkuWCwabZ2zK/0lVBgM27uM94yTLAAAAAAA4s74fxthjkPYf7wnbfcQeABBTkg8A2RrJ6Opq7OrKOSDN81yCWj9Wqn9gysXW2PfD+P31mWXZb0DtMqIZvv33/TCWZZFLj+cs1Lxfm9ZpDn3P25v1ATDdn+/s9bhtPmbJXMDu1T/+ip0AQ3F6AF6PmzXAbG0SWXhL/zg21wdwbeWxvgSXZZFfmzZXF1sKMBWgagAS5W9r/yx/ZKn5dW1LlXMFkDjGV+z+YwqVAddep6urUSWgqURktoVa+0uvAJLcBkWaVHBNBZmtLWVOFeCsfF8AU98BOQJz7peWwOZ5S/8DKsCB3J/vxTX4EdfhMTnv7V6bNlefa9ukxOpfZRMVXLY1qN4uMY6t249ScxHrHSR0/yyBDPoXZy7ld6rdLMNH/lJOTy6xEmAIXksg2w2GvPk9+i3LIg/xWyTf4PfdTpbahk6Fuhf9U/+bOmYNpwoQK/D3Hod6COYqwVpbMr9ktZC6li3AfIIPAAAAAAAAAAAAAAAAon4AsyZK0do12JIAAAAASUVORK5CYII=","neo_edge":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAAAvUlEQVR4nO3YsQ2CQBSAYTHuwgrWLmHjHs7AHjYsYe0KTqMVnTEc3MvD8/taCP8BITzY7QAAAAAAAAAAmtFFHfh5Pb/m7NcPY8ga9HP6c7sR/SXtfa04bMHp9ijaFvoAlC6mtX62rPP/pet+yF5Aq6Ybfb8cv24nV/X5M3MG1M/rl3Zr9te0fQPw16o/AP0wdlF/NvS328887zVtbwCIMs1mn2a0pXOb/vb7c7pR/dK2NwAAAAAAAAAAALThDZeXir1z6wX0AAAAAElFTkSuQmCC","neo_edge_angry":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAABFUlEQVR4nO3XvQ2CQBjG8dNlXIGaigFIbNjDFXQHSxqXoGYFkyspGMD+LAyEGD2D3N17B/9fQ6HJ8z58vKhSAAAACdO6M9IzSBLtz8nfcP++LMz0KJGvdWekLkLq/fdLw5V6PQGP8zX4SXjPk8rfav+R5BMYg83278vCTFegxBNAvlz+OMT0SH5a+Tu34yh1Px1nDXK43JzPMGcO1/mp9V/0I/CbvG6dfCfEHFK5sfT3cgM0VWYNz+tWNVXmI3r2HFK5sfT3tgFsBX8NFnIOqdxY+jt7/8x99w3W8g5Otb+XDYB08C9gJRvo3znYAHBvuPs+3YW2zyTmkMqNpb+XDWBba75Wnk3ozK33BwAAAAAAAABE5QlqVCNzE1fYOgAAAABJRU5ErkJggg==","neo_edge_bash":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUAAAAAgCAYAAABjE6FEAAACLElEQVR4nO3bMUrDUBzH8V+lOHkCK7hUip5AcAgInkEEu4ijux7B7o7ioiCeQShkEDyBRXQpWE/g5KLT0yTGNi95yWuT7wdEabDf/FPzeFaUAAAAAAAAANRZS5JeX9++bL9x9fNC78snWjk71sf5pSSp211r5TkJ+vTp0/fRb0lSp7NufQJpJpNxrgtAnz59+j76Sy7CALCIYgtgGD7EDr7cH/x8VCHZrxrz029yP6l/9VT7fmwBDIIdry8Cffr0/S6CaYtOlQth1f0/vwIXeRFc/C5Pnz59P/3+1ZOuj7ZiC455rK79dvKBMHxQEOzYPo+k/G+C0qdPfz76SWZByrIIRfvPp/uZFqPe4G7qOZfdjy2ARS5+Up4LQH/++i7PaZYs/aznw/z289ssNmXw0Y8tgMkLu7F3W+jJd28eNTzcznzM9Q9a0X7T5y9yTnluwCx9m/Nhfrv5JcUWH/N13gVpEfptqZytsw369exnvQGYv37zm/nSrkH0mO/+n/cAXfrvxZ91jH49+r4xf/Xzm51vZzPQZBSmdsxjw8Nt9QZjr33nC2DWrX9Z6PvtR/m8AedBk+efjMKF6Je6A0TzzMsN6EvT5zfvafq6DrZ95/8K1xvctWb9abtM9P32fWP+Zs9vi/8FhlNNvwGbPr9hrkH0c/QjeqyOfUm/29C07WgVW2T69OnTn9ZnBwigFNN2WlXskn33AQAAAAAAAAAAAAAAAAAAAAAAAABw4BtbUOGkFBxdqQAAAABJRU5ErkJggg==","neo_edge_confused":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAABDklEQVR4nO3Yy20CMRQFUMiSRiKlDJqgFCgh6YNNOqECJBphCyukREKTIRrP9djnbAd037Pxh1mtgOW6ng+36/lwS9eR0nv/cckJ+JmbrEH/uQUYza9hApL5+s/2n87/Jb0LpLJrqKF09phdNj0H0fyum288f8wuu+T+36YsJGXz8blO15BUsv/ex3YR0jtQ2hz99z7Gg3ofnB76H+ox3X86H6Btre6yRf7gXPa70YP1/vU9eQ3y5Y/9bBNvgajX9nj617O5FFsA6cbl1/3Dq4UTgGZtj6c/N4JJ71+v3L0eprwDypf/6necAHTNWyD5Xec7AaCExyp8thqHnsmXP2e+EwAAAAAAAAAAANpwB0UPQglcE6xkAAAAAElFTkSuQmCC","neo_edge_done":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAACBUlEQVR4nO2aP07DMBTG3YoJuAESawUHqNiQunCELAzMXCC5AFJ7gc4duvQIXZDYKg5QlLUSN2gzYiZLKInLS/znxfb3W6rWab73+cXPjhMhAAAAgMFTbE+SOwZOUvcPenJcLeVxtUz24knd/znGuoZqX0TTYePpQYynB2fnH3pl7uOfO//c+lbhrkDQh75OXzsD2MSkApt2XLUvpNLnqirw73YGNtG/8BHAz+dt7/9ev7yOuLRtAf+8MZzT7925x9VSUpJTrzqX93OjhHZBV/E4Y4jFP3f+bek7T0Z9CjetaFTKPCNN95PFphFPsT3J+dOVtUT9/R6Cf5tw+afqOw3GRwXWXaxDuADgn3cGpug7C4Q7AWWeydl6J96fH1rbVRtVv9oXskviYvPfR59yHLe+l10gDlSCZ+tdpzYdPtfuNrDtP1YaA8DmQ51zHeyq88s8k2WeyfItF0KI1gqoftNVx/+gbieG6J87/771GwPA1s0fdwX6/vpwdm7KbBCqf+78+9Y3FquvjdXa6+bukZQE7jWgbf3U/HPn31Tf+B5AVw1NKnAM74Gk4t9F/n3qR7sLpGKYLDYj9dnW5lKbchz8YxeoF6m/3pu6/yBQo7BtNFJHKCemF1no/k3h9k/RJ80AqVYb34/thwp3/rn1AQAAAAAAAAAAAAAAAAAAAAAAAAAC4RczVQvGt/qhzwAAAABJRU5ErkJggg==","neo_edge_err":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAABr0lEQVR4nO3avUrDUBiA4S9SnLwCK7gUgrOL0iHQmyiCo6N7ewlmd3TskksQQchQ7OIsxS4F6xXo4lIHaU3TtDnN30d63gccQhrec8wJPS0VAQAAAGATR0RkMvmY73rh8c+9fB7eylH/Rr7uHkREpNU6cbIMgj59rb4jItJsnu48gCSz2TTTP4A+fa3+QRFhoK5WHoAwHK6cfH+6Wv5VId6vmnZfROT18mzrMf1irTwAntdWXQS291G9tS1QnkVQxF7O9n4ei37/8VtlHHXsrz0AYTgUz2tnGkDWD0H0/52/vG09TuvnXXy29RvRgzw3P27c6xoNxPWD5aJJ6hc5pjQmfdPxZJm/yN+eN3rT48em6Jv1S/sadNzrzjuDkTxfXyS+dnHO9QOnrL7JNWX2bZ9/HfqN+IUayuqbLMAy+6bo6/Ub6S/JbtPiSzu3LzTn3xmMNrai52zvF/4AmL71VEFjAWrP36QfnbvrT63ul/oOoEF7AaJeCv8phOsHTvyTvU20509/t/7e/RZI+wYAS4vtSNK2pIqtCn36af29ewcAAAAAAAAAAAAAAAAALPULn22s4VmNOLoAAAAASUVORK5CYII=","neo_edge_happy":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAABgklEQVR4nO3aMW7CMBQGYLdiqnoDDoDoCbohcQmWDp25ADkCvQBzB5ZeolI3TpCKsUNugLKayeJJBPTsvOeXuP8nISIZxX7PzjNGOAcAAAPS1pXP1ddjro6k5UxSySbWA4CLsKifXrYP9Np2VAPT1pUPyaHXJSkxJnGaSbKeAOv+2SwH2tX3cbPyx82q15hodelzHwsp8SfvL21d+bBXSe9TqfdMmfzZx9dVPxox5ZASf/IpQHvyLZ/AsUy+RI56HQM1EiW5sJb7Q1LbGHAeFE784hMYW4a6SrDEGJb7g/t+e3XhnaJtTfOn8rRz89An/lsPSkz8RS6A0+fON78/Zv07l2cB3BITv9ovgZbllxt8DhZ5iIlfZQHQEhPTVhpOHqyJlZ9Q8qbzBXsFTucL9/y+Nt2GpEtwbB60vgNxPyteAWLKj1apDkml7/RF27RYbkMx8YstAHrz/2xseSjyFDAElqcAcyH4riTcaysNJw/WRvuHEAAAAAAAAAAAAAAAYDkD2NYkN/ooxuQAAAAASUVORK5CYII=","neo_edge_idle":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAwAAAAAgCAYAAAClxR8lAAAB1UlEQVR4nO3bwU0CURiF0cHYy7Tgmibc2Ic10AcbmnBNCyytRFckExNlNO955/GfkxgXED68w6gEmCYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGCapl2PG728Pn+sve58ODW/D+l+den90/3q0vun+9Wl90/3q0vvr6+vv85j6zhjPQD8AWwvvX+6X116/3S/uvT+6T4whoeeN74/nv902b30q7N/benjn+5XZ//aksc//dir3ncfxuh3fQJQ3dYP/j3bH883f35/hOgpvX+6n+T8z/eBbWv6FqCvLz2+vTx9e92fLhu1X116/2X/1u1fL58P783vR1VbOv6JfnXp/Z3/WaMc/17nvv52jv/a+9Dy/B+x7zMADW3tBPAP0P9K75/uV5feP92vLr1/ug+MpelbgObDaZf8UFG6X116/3S/uvT+6X516f3T/erS++vr6/+u7zMADY34AKCd9P7pfnXp/dP96tL7p/vAWLo8Abj+Elp+X34tL7vHfnXp/dP96tL7p/vVpfdP96tL76+vr7+u7xWADkZ6ANBeev90v7r0/ul+den9030AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAYyCd/Ol9ayXosYAAAAABJRU5ErkJggg==","neo_edge_listen":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAA+klEQVR4nO3XsQ3CMBCF4QPRMQgrUKdhhDTskYwAC1CDlIYRaKgzQaQMgFgAaE2VLopy1iUnOf/XWuSe48N2RAAAABR+TRl+TRm8c8BJt/g0wUKx8GlYx/yIxQcSsbJ+YPn4qnaH02HrmmGK+poM3vNPozAZomtvrAO0Ra4KsDvfzf8BmgxT1Ndk8J6/WQN8rpcg75u8rB5IhllqR30FjJFVddQYGeatPVkDeMuqWp7Hfe9LGBpLxdj5m50/2rO/Y3kGxmSwPoM970Ax8092B8A4rjdQEf9b8NK/AtgBYK/rwL5OHBpbYgbP2m2RB3YAAAAAAAAAAADS9gcrtrmPkHzN6QAAAABJRU5ErkJggg==","neo_edge_look":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAAAmElEQVR4nO3ZwQ1AQBBAUTSjD00oRQ36cNGJFlTDyU0EGZLJvndd2b+nzWxUFQAAAAAAAAAAAACQUP3FpuvQb3e/bcc5/Az6+vr3NNFxII9PL4BuWl6tZW/rO0OWvgkAChb6/njy9jhEvoH09fWfMQFAwfwF0NcvuG8CAOIdt9DZbXS1pq+v/1/fBAAAAAAAAAAAAAAAALnsKNrLooNwRHIAAAAASUVORK5CYII=","neo_edge_sad":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAA7ElEQVR4nO3YMQrCMBTG8ad4DMeCV+jsJVzaQS+hV/ASnVw8gktmT1AQOnoFZ11akGpCwCStff/fmJR+4fF4hIgAAJSaxfhp09yf/bUsW0bJIv+3/HmKcNc6+cPmB28AANodLo8k487XUOfRlvtBfQFa6uugrQCjKXxrbOcBMBZRHidu+433yFkdz8HPQL5/Pu8AytEAyi1i/Xh9uoqIiCly5z75w+ZHmwCmyKWsaut+WdXWw5GfLj/oBOhfPrZmZ/3WtRcqP7V/zJ/0HSB1A+JN143futK1R37a/ElPAO14AgYAAAAAAAAAiMgL/eLLRHAFogwAAAAASUVORK5CYII=","neo_edge_search":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAABv0lEQVR4nO3YP0oDQRTH8Re1s0ofC2HBQ1gE0ngES1HwBBbmCFp4AtMIaXIJIYWQEwSEDRbmDOkkFjJhWfZP3rg7L8l8PxDYkOz+dt/Mzs6sCAAAAAAAAAAAAAAAOBQdn53SdLnOfk+SntdxfMWeDzTlSLuD6/yjRXfT8fM3RJtizweadOKz02jRlaer047I39Mv9A0Qe34dZii2rOuvyfcaAFznL/P5eL31DXHxPFEXJ/b8Kq7x+/1LERGZTj8kTZfrn9eHIPkittdvnW9df22+egmQDclvhxJ7fp3RorvZLmt4tMe6/pp89QCQXfe6zl80xRiMZ6XHqPqtqfy2WF//Nm7f72r/0/Y5bJMT4hws8q3rr8n3mgEkSa+T/YiIrObDYE/CuvzBeFbb8P8dhCyvv87x/UvhNsKwrr8mv9En52o+XH+/fan2aXINFHu+W/vmG71qGthGvsYh5lvXX5Pv9RKwjLbzNy32fKeowc9uznfm/A6ddf01+a2snWN+C7zL+UWdIKbrt863rn9Rvtc7AOwnZgC2rOsfNN+NQkWjUdVv5JNPfrh8ZgAAAAAAAAAAAAAAAAAAAAAAAOyXX9HWuakeeYwMAAAAAElFTkSuQmCC","neo_edge_shock":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAABh0lEQVR4nO3aMW7CMBSA4bjqRA8SiRN07tIjZOk9kiMk9+iSI7B07gmQMjJwBFjdyaoVUeoYm8dz/k9CiWSk55fgx4uhqgBAo/O+s5fOAYR5kp6AZhQgaEcBAFaMAgAAMXgEAATNF+DUNnZqGxYiEMhITyClmMVfD2P0NTjvO7vZ9mZ+DmhR9B7A2+d31Fgof8Fvtr2hA4E2z9ITKNGSInBLBwLcqqgOoB5G80gLKncHMtftTqvuPsh/ef5FdwBfH69RYxr5N1+6A5GIT/5x+WcpANI3QIrLZa37AN3uZPv3l2Lu51Ia8y+6A5B2zw5E+oMn3X6Tf1z+FIBC+XsM82KTY/+B+DrjZ6maU9tYF+Svbzo3fjwess2hHkbjjqFjqWKHvjdl/Hv/D4L4+uMn7QD8CfzX4rrxejiknAKABYr6GfBRuKruH/2XP5Y6ruSmKvH1xU9aAKQvgO/aQsu5CAFUv48Dl55Lro0hDenrT3wd8XkEAAAAAAAAAAAAAAAAAAAAAABAlx9/wzEEPTmRCgAAAABJRU5ErkJggg==","neo_edge_shy":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAABgElEQVR4nO3av23CQBTH8SNKmQ0YwGIDd0hZgsZF6izADF6AmoKGJSylywYRJYU3oHcqpBNB3B/f493lvp+GAqPfe+b+YWEMAABAlMt+N9mvJVloF4Cy3Rv0bx+fxYyrF+0CMI/26ns72J89+Of2X8xMxV85rb6X/W7SGvy20BqK3gG0Vz9t2quvdnaK/ovdAXJa/bRprL45mdN/0TfNngQ1DwBUrNbjDwDMJnJsOG033qty0x+T11Bzfki2RL620P5fpQp5P3yboWud15Cvl+26Jpb2AhTSv9hj0KFrH37Bkl9A7fnavV8zUlwTI6R/sQngusmuIskvM9s3Q3IShvQvcv5crtZm/Pny+kzKLbDm/Jjs5Wot8vj4tN1MvseQcTyr9i/yG8C3ACk154dkp67THoRD575+6FrT9OekNYT2n/QI1PTHheZThZrztXu3aSwAsf0X/V8g5CWnSajuuh3eeyT26D3yy87OoYaQbHYAAAAAAAAAAAAAAAAA4H/4BV7YT4lQ8CyWAAAAAElFTkSuQmCC","neo_edge_sleep":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAABEElEQVR4nO3XwQ2CQBBA0cHYBSZeSGjBs014sQ9roA8vNOHZFky4kEAdeCJBo7K4uyyz/HcjJMwOszMsIgDWKwm9AJipqqYbXmfZjtqt0ftGsMUumihkJ1ZV07mOxwb4k49ijMUbXruKrXYDxNaJoahPIpZODMV68XSibs5eHp24Yq5/TTAfb5+Ax+VktCnyooyyc7Xkv7V9wFJHr5YC+GKa/8b3QrBs1hPgm+P1LiIit/Ph5/1Yacnf+fgzHT09XyM4TfedyHgB2rZ2Gl9b/t4mQCimBehfTF7UXtczt6n5Oz8D5EWZxHqwMqEt/+gOgdoK4Nqi8u/H0aexNPVbSXw/8aObAAAAAAAAAAAA4MUTb9ifKNTlAPoAAAAASUVORK5CYII=","neo_edge_sleep_bubble":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASAAAAAgCAYAAACy9KU0AAABdUlEQVR4nO3ZP07CUBwH8NY46RW62cTEEzi7eAQXR2/gAEfAM7i6eAQWZ09AQtKR3Qk2U6eX1IYgCLxH288nIYQ08H3l9f3y/mQZAAAAAAAAAAAAnIjVbFynbgO7yVM3gP1U1eLXoCvLImqfps4PVrNxfXEzycN7ijbAoFTVom4WgPF0WbcLQp/z28yAIKJ1gz12AUqVr9j0w1nqBvRFezbA8TSXW6nbwn6Oslaejx62fjCuX94P3obY+VW1qMuyyMfTZf109ZV9vz5v/d198kPBC/su4fMQ8jft9Qzt+etyfq9mQKlnIZP7y6ibn82B3y4Gfc/fZqP57u3zX9eIp1cFKJWyLPIwCGOfApVlkTdfMbNPIT/LTnc/SAH82/mxfjj8wR+PtxuvH1IYAPPRQx07vz34Utz/EPMdv6/Xlf4/aIftsvYLDrkGlT/M/FB8hnr/Xc63BKPzzHy6yymYfPnyk+WbAQEAAAAAAAAAAAAAAACcvh+R8DOOr3CPkwAAAABJRU5ErkJggg==","neo_edge_sleep_cap":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAABgklEQVR4nO2ZMU7DQBBFJ4gKrkAZyRInoKbhCGm4BUXS0FDZZ6ClyRFoqDkBUiQ3EUlNRbrIFAi0CmS9k93vydr/dZatzPz/Z61RLEIIGS4j6wbIX+p61bjX4/EFcxoiu4OAgJPlwfIk1vWq6aIeByCArsJw67nXyNpZDMAQTqIVSYRt3maNiMjZZQk16lhPYlf6EZxqHm4zZPb8+Xu/vDlPaoYvfFQA2mFD6vcRo/+gJn1huCa4xBjSNng/Bjy83yepFwNCfxsx+tVNhbyG95nggjLEIoDQHlyORb+qCc0yFmKCr7EYLAPQ9IDqQ6MfYoLmDwzUUmcZQE76VUtgKNvHO8TPBvMdwEfQsyWgfk76IQNgjXUA1mj0nwD7IBkAewNcP72KiMjL7ZX3fl/JRX/SBWQxnai/XhXVPPkStJhOmtAA1utlsvo56u/VDuAGsE/47v2iWmKb6pBD9CfdAYpqPkJMdC7kqL9XS2COAaRk6PoJIYQQQgghhBBCCCGE/MsXlFzmtz2sF0cAAAAASUVORK5CYII=","neo_edge_think":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAABNklEQVR4nO3ZsW3CQBiAURIxRkokVohEgZQl0rAHM7AHTZagZgUkN5HYgxTIEgXEZ59/bHPvVUg2fOATx52ZzYBivQ39BriqqvOl6ZzF4iNsvPTL7L/3/YK0lzL4bc7T109lAoCCmQBGZL1eNT7W1++TewAZ6iVZ7t6szdLutqWvn9u3AujodtBy92apA3hv8PX1c/rzrk+kX5F3mPX1CVBV50vUnWF9/bH3R2foC6KvP7W+ewBQsLB9x2n7nTQTLXc/Ie9BX1+/WegK4Gt/7HRMX/8VDP35U/q2AFCw0L8BD5vPTsf09XPVv3CPOs/4BZ7C9e99Akjde0TR1085r/4CLHe/g/SjtO3bAkDB/Augr19w3woAiFHPQvdmo2fslfT19f/vWwEAAAAAAAAAAAAAAMC0/AGQU8GjPM1KNgAAAABJRU5ErkJggg==","neo_edge_toast":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAAAgCAYAAAALxXRVAAAB6ElEQVR4nO3ZzYnCUBDA8XHZky1E8BKQtQLBQ8AmvNiHlqB9eLEJIQfBClwEL8LagtfsYXkQxI0vOs/Jx/8HokRhXuKMMy+KADDTsV4A6uV0+sluj8Vxjzx60qf1AhCedtEkyVhERNJ098KqIEIBNsL1sMi6w2VhQWkWTcjCa1uH/bBeAN4jTXdqheOKOZQkGQePURV0wBq7HhaZiEh3uOzkX9/7bJKM1Qow9OjZptGWAqwxV2w+I6hmUofeA2r+WFQdBdgSWkWT34/Fce+1Rf2jLcUnQgE2wqPuJ/KepPbpxD64ywqU5Pag7hl+Gnt7t+2O86lXIQxWG7Uc0OqAbRJsBLVIgCrFr4LJei/b2aj0e8/KF5/19a9LfPaAgVgnAOqBP+IDmaz3Kp+ps6Lze8e5W8f3EezXN4r6mYgUjkAiIpfLOcgarOMf59PMZwTU7oC+ndcJ1YGjqJ9tZ6O7o647Nlnvg37/1vFFHuefenDrBLCO77gEKBIiAazP38WPvhK5fKetje+LPaCyMl/AXwc8q8Z3CVU2EbT5JH+T4/tS3wMOVpuO5Y0F6/htZ3396xafmzDKrBMgv47b5/wj/x4ayo1B98ahd4xIxCd+1ePTARusqNPR/QAAAAAAAAAAAAAAAAAAaIRfIKtDvM/oq1QAAAAASUVORK5CYII=","neo_edge_type":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAABFElEQVR4nO3ZsW3CQBQGYBNRMQFFSqRIzJCKAdJmlDAC2YOGlhkomAApEmWKTEBLKopESJyx79nmvq/Fut+/zzqeoKoAAAAAAAAAAAAAgAEa5Vj06+P9nHrty+cmyz10SX/9U6/N0b9O/rjt8Ginw/I8ma/+PMSuNyCS/mX3b+op5+KL9f6uz+qYzFej02GZvOGR9C+7f9dSnn/WAyDK/2+Ai4gXsA/071//xXp/M78Pe9Dq+HM8ftc+iWez59buQb58+fU8xARQ+giof9n9mwg7AKa7bTXdbVtf99qPQJH5qfTXv4/5g58AUjb/kelfdv+mwv4G/Hl9i4qSL19+Yv7gJwDgfg4AAAAAAAAAAAAAABikX1TGsz0P++QSAAAAAElFTkSuQmCC","neo_edge_type_kb":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAABL0lEQVR4nO3ZPWrDMBgGYPXnGM0QCOQKhQ6BXKJLIVNO0KFnyNATdM3SS3TOFQpZCr1GaSdDKSROXJvPkp5nySDjV59kC8lJCQAAAAAAAAAAAADI0MUQN31/uv8+9dr55nWQPkSqvf7aRc//OfnXfYePQfQERIuuv/b8nFwOefPldteprRS110+sU56/QReAaLW/gNH115y/3O5a88fwDPZ6BPi79Xp7uD147bG2XEXXf87Wt0TR9f/Ob5vfpn2++Rgkv60PTVtR3wCiX8CxiV6Aosc/Oj8HRR8BgOMsAFCxXv4C2e8/O5+9ZrObf/ehyf96eUwppXS1fg7J76KkfOOfX36vO4DF4q7Tb18mq2marKZh+dH1R+cb//zyi9oByJcvHwAAAAAAAAAAAKjHD5T31410qpyhAAAAAElFTkSuQmCC","neo_fling":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAYAAAAAgCAYAAAAbrK/lAAACk0lEQVR4nO3csW3jMBSAYclwdTO4FBDgJkidJdxkixT2CJcZrnWTJVJnggAGVHqGdAelOBDm+UhKlPhE0u//AMEwKJPv2RH1RNlpGgAAAAAAAAAAgEzOh/1wPuyHtV6Hen19HkU/b+n+lyJ/3fnH2uYOwNb3l3/e3K7btfZzJnOEfH0ehx8/f7Xmsbb+lyJ/3fnPsbGf5K60u27X2ptrn6fTx2g/U/ZBPaZWXdIHZ2z/qapF8tedv6T2tur+8/tldmcPr28ib/ztyeXp9NG8Pz8693W1pY7LxBPb79zXaVZr1ZUqbvLXnb807xJLaJL17SM9sZ0P+yEmrqXx+Jakll7tcAKIE1t1SR5wOWIhf935S9r4Gt6fH4NLKVMm4lh9fxnszRfXmFRxsSRVhtgDTurSO7b/VAc/+evOX5IzwLUr7aliK28tS1K4KqkCzIH8decf6797AF23a0uZaG+VFlepJ8p7VMJnnzMGrWMTg+zYmynLHFqVtiSlnVlKcy2phdruJQatYxODnKp+B/Dw+taeD/vBfrTbQ21zcEK8KqECM/elXCfUUNu9xKB1bGK4il1uHuO9CZwDVyMIMX/gvupr7IsLtcegdWxikOO8B9A04Wo6daUdIzTm2vGsVRXP/dppDWuQqceViCNnDFrHJoZ1xt7WVmmHEko9+Ze2JJWbqWxCl6ChdgBlGb0HsOaEW5raTo4S7ApkbGK321P96tm8Puc9iJwxaB2bGNYZ23sC0Dzxz5Hq/er7y+D6xfHU6tre73YStvsGABTILD2Zf7K3dLP7nGvOmKmZfl39h9ruJQatYxOD3NhFfQ0Uf3XdrvVdCcSg8gcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAKnwDSZv7g5TFHa0AAAAASUVORK5CYII=","neo_happy":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAABhElEQVR4nO2asW3DMBBFmcBVkA08QOBMkM6Al1CTwrUXkEZIFkjtwk2WCJDOEyjQANkgUMtUhA8GJfBokkdS/wGGBPDk4/8kj6JhpQAAAGTE2Hc6Va77VImkSWlqSaykOwAumEn68Px2R+9le1U4Y99pYya9z5kS+lgcHFOlB0A6fxR8RQ1to4e2YT97/ZxrflotuDljEEr/FEneAca+02Zfc9nTbHE+JlBc91JOP1Nyq/4pkpwCfAZfcgXmNvihsHma7BgYagXuTufJZ+faasFX/9TCchoUbvl5ev8MvoKGttG701l9vb4oc6Vct8XqAyc+ZB9C6LctrGImwN/xQ//+fDvFrjdb9bg/VDUBYulnbQGS5ddVPDfWBwkfYul3ngC0xHDaaqM2H2bLhCl5683WeVbR2NB7ICc+Rm5JH2Lpd6oAOZRfI4he6ccWExpJH2Lpn/0hyHxRDi+BktTsQzGngBxYtA9GvM2EubbaqM2HxfwhBAAAAAAAAAAAAAAAAABYKP94G04f5jXQqAAAAABJRU5ErkJggg==","neo_jelly_full":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAABMAAAAAgCAYAAAD0QQQHAAAGjUlEQVR4nO3dQW7USBQGYAfNKjM34ACInIAdEps5AhsWs54LkCOEe7DhCGyQ2HGCIA7AEcg2s0CeMR63u2xX+VW7vk9CadRuv6pO/e1y2Um6juo93N8+RrcBAAAASos+/42uTzlPohtwCVoPQOv9BwAAADi0fvEnYhHo4f72cVg/qg3DrwAAAJBb9PlvdH2oQo6Bv2Uf0cGL7j8AAABtiD53jK5POX4EMsH1zd3VnvVKBG7LPvfuPwAAAG2IPv+Nrg+hcg7WNbdR5g7L0h9jjO4/AAAAbTjS+e+a+uzHnT0jD/e3j9c3d1f919z7PbdN1/2842r4eK/6w+0i+g/M+/b29exB9Nm7DzIGByX/0C7556iiz3+j67M/35AJJQbrkn1GhyW6/1Cjc5PPXolJaGrtkm1Iacdc3duPPx7v/vzdZwAXSf7ln3bJv/xTXvS54rB+P96X5mnt63LtJ1f9o/PmVCj6AwD4z9LJZy/XwSe6/po2jGv3k9+tk2BXwNlbdP6i669pg/xzFNH5i66/pg3yz1rR579TC2Br5VoAi6p/dN6cCxN9AFBf/cj6exv299X7L92nNy9mtx9vk+P9SG1Didrj+kucmgTv0YYar4Crf3nkX/6XtOPo+Yuuvzf5l/8l7ZC/svbuf/QCVHT9o/stugGkSQ1CqVsf1Vc/sn5KW3zYl7dkAj621+S3f03EFfCj5i+6fkpb5L88+U/b7mj5i66f0hb5L0/+07aTv31qntquVFu2jP8j1D+aJ6kbfnv7+nHJv5KNbs3aA4D66h+h/nCfc/st9dnz9PnLruu6pINLv03/mj3bUKp2TV69/7LquS2ix3/r9Yf7lH/5X/PcFtHjv/X6w33Kv/yveW6L6PEfXX+4z4j8Rfb/2bsPV/1iWr/ANDXOxs8NX3fJ9WtRav0peQGMOkQcANRXP7r+kg+13Afh718//3JFKeXxH3/9nfXgs6QN379+zlm66zoT8FrIf95tU8i//NdC/vNum0L+5b8WLeZvKKr/T5+//Hd8T2Vg+FyJ8R9d/6gW/whk1C140T8DHl2/635d5R2/z3PPqQ/rPHv34Wp4W/XULdb94+Ft9zlvwT+3/1J1h/oJ+Kn34tfHXZGr8N+/fk6egJc4CegnWHPHv7nnuTzy/5P8y3+L5P8n+Zf/aJHnf0vGU4mxF12/hvWPrsu//uQOsB093N+uPjBErwDnqH/p/T9Ve9wG9ctegTh1CzDn3X78sTiD49uplz7OoYYr4J/evDg7/n3+yH/N5H8d+Zf/I5D/dVrP/1BE/qLP/zimswtg45+pTAng1OtIc2qRKMcBYMsCVPQBSP2260dZcnX11FXRXNKvwE7XHf4p8pztKq2fgPfvf+rjnG2IHv+t148i//HkX/0o8h9P/uPr7yX6/HfLOXLkvo+q9PrTRf0VyD1uQX24v328vrmb/PBcW78f+Nc3d1fDx6ltmjoAL70Fuu/XXP+G203Vn/p/yuMa+r+F+tu+/7nM3QZf+vb3I+gnv1v+GlPE+Iu29MRD/uW/RvK/jvzL/xHI/zqt578Xlb89z3/n2tDve6rG3HM11M/hiD8CfPYOsLWr6blW4Ycream3oI5fl2o4SHPWv765uxoO/qkAPNzfPg7r514tXrL4VaL2uf7DOSlXgcbbbLFmYnFqUlSyPUvauXbyGy168kc8+Zf/1Mccj/zLf+pj8iuZv+jz3+j6tdpz/WVK6fUnvwNsIHKQpiwSLb0SMVXjXBvm+h99ENraf/W3ifz+9x9o4/3PXZ0mn+jsR4vOXg1tkP92yb/8y3+75L/t/JfOX/T5b2r9U32cey6lfoqt9fm/5AWw8RvcB2K40lbim1B6BXBs6sf/ctW/hNXfkm28hP5Db+5AX+J1c0xA4yegtEX+6yH/7E3+6yH/sL+911/m9jf+usf60y/6D5epD5m553LVXvKvhvq5b6Mc9ivlcXTtI/W/9frRfR/XmKpb++Tn0n75bG1qGIOtZrCG935YQ/7bU8MYbDWDNbz3wxry354axmDrGYzMXw39b1X0+kvfhuHX1OcIEv1XH1qvz/Fc6gS4n/yaBMN68g/tkn+Ic0n5iz7/jK7PeX4HWAGlf6FeahtK/EL71NrR/YeabP0LTMDlkn9ol/zDfiLPf2uoD+GiB3/r9QEAAGhD9PlndH0I1XoAWu8/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUIV/AKGuycTx7OM5AAAAAElFTkSuQmCC","neo_listen":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAABGUlEQVR4nO3YsREBQRTG8ceI0IECDBXIzEiUIBGINeBKoAEpgUQJEjOyq4BRgA6QnogAs7OPXXtn/7/Qrnvf3j3vZogAAH7guk+y6z7JQudAIPeHn9smoEP9yuO9LT9/UG1PS3kMWnSFuKeFCAmnHhOAhw9EqGSzKdlcVNNh2q9ZXVcj9gzBamsLf/odMoSpXbHZdJwMVAEWms2WYs/gq7ZxTJyX80xE5HTYaWpLo9UVEZH6aPz1GIo9g+/aL/8DmPRW6UdrLsWewXVtVQOE1lulsh123h7UtPYvfJzfOB60751nzdn66/EbewbftQs1AeCeVWdqu9DFr44Mv6nNBICdewe+60TTGhnyXZsJAAAAAAAAAADAf7sBzMHheai3Hr0AAAAASUVORK5CYII=","neo_paint":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAaAAAAAgCAYAAABU8aw1AAADFElEQVR4nO2bv0ocQRjA52JIkc4uqJ0HYp7AQhB8gLRpbE5il+6K+AixuM7ujkDAxjYPsCCk8AmUgJIiMaRLZyEcZxHmWNe5/Xff7rcz8/uB3B2ze7/9dp3v25nZMwYAAAAAACAWenmNNze/ZxKSfn8j14MfP378sfvvr45nr99+nm8bg/+FhADaYe3hFD9+/CV48/0bfg/8FCBPsBdfKwngx1/FL50As/6i7/+7+84b//3V8cyOPuz7WPwvSx8lqJHt9GsPp+bPq4/48ZvpeLhwv5WjkZ5/e0/EvdC/m++Xir0Nv532yk6BxeBnBOQB2WTXZvLDX8+fVxik/ftnl873mv676wuxc+Bj/F31u0Y3mv5gH0JI36XF6E+Dv33/dDyc3wU25S+T4FeORtH6tc9/1/zpaTbXSEfDzwgoULQXjLWZ3K5qH4LoKMiF5DRTaP42js03f5Xi05Y/2DWgX19/GmOGap1E26/N5HbVfNj8p30YwbPo/6vp4td1f1s07bfncZGn6Pxn26sWn6b9wRag2AmlANqRjC1mZT8PkkMzTZZPELX9S1nxL+uXuvnR9lvaKuht+0sXoKoHIJ34Qr0AvlA1/oExIgWgbsefJktpn/lt/Dax2u9f9FkK4q/p3xyJjMLr+ifmy5P9wQ0jIE+IvQAOkkNjTHHHl0q8XSP2+Ougmfybcu+fXZrkYKdyW1f9hQ8h9PsbvTpPcUzHQ5GkWdcvBX78+P3zS+efvMeLXW1S523r5Ly3dXLes57kYMfpy7al9+uyn6fgAAA6zvr23nx04RplpNvWBX8E3LS/cArux6f3Ir/FqEvsfm2In/jx5+NKyNLHfXd90ci22n7WgDqOdgfUhvjjjh/CpnAKru5cYhNzkDH6tSF+4o+5/2n7Q4c1oI4Tewcg/rjjh//Ya5l+Tf+5tvHBX7oAhXoCfPFrQ/zEn32Nqf9p+0OFEZAnxN4BiD/u+CH/+rZx7bX9oIxdkHYtTOe1hQLxxx0/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAczwChJPUdXuiW5EAAAAASUVORK5CYII=","neo_poke":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASAAAAAgCAYAAACy9KU0AAACI0lEQVR4nO3aT2rCQBiH4UnpyivoMiB6gu4EL+Gm94hH0GMU3OQShe48gSUgdNH2Cm7TRZgyxJg4ycRvJnkfKAqTZKb585svMUoBAAAAADAsl9M2lx4DgAC4Dgu9PUJofC6nbS553KX7b/IkPQDfZckmz5KN9QE015ssd9HltM0ny13kfoRAuJ6lB+ATPVPowFBKqe+3L6VUEShdtk34ANe8DyB94c/3qdUF3GY9HRJmtdI1eADc5n0Aab4EwfpwVO+vL9ZtbT0ygOGedOUr3X+TYALokcyDpi/gLNnkOmCqgqbc5vrC9yWAYce8rR9j/02Cewi9PhxbtXU1Xaz+Q6eqyjHbpotVb+NAWCbLXSR58Uv338T7CsiXCuT386OXZW09+hYQBdsKVLoCDqX/uwNIegcUFUjx/b4KJHXZvRhfAhgF6QlAun/XvK+ANF8qECljDWBNegJEwXUABvcMSIo+oc1P869qGZfGHsAYJqsKSD/krUvAunaEqe0vcEOoQsr/e925bba5eg1i6P03BpA5gKZg6WMHaPN9GmXJJjc/y+O81eZKXYXTZ/WDAhPg8ATzDGjsfAhgCdIToPkjQJv1uhp6/40BJL0DqrZJBdKf8/knj+PZ1TG/t7owlyuHgLltQCmlrF/vH9sMPEY6KFy9fT3fp1HX8PFhApQ+/4fYP7dguBLHs+hWJWSDygcAAAAAAAAAAAAAAAAAAAAAAABw5g+pPOn0tf+siQAAAABJRU5ErkJggg==","neo_sad":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAA9UlEQVR4nO3YMQ6CMBTG8Wo8hiOJV2DmEi4w6CX0Cl6CicUjuDBzAhITRq/grAskBAV5pQjk/X8jbfmal5emqTEAAKVWtguL4vFqfvO8rfX/yJ8mf+0qvOu7a+S7y7dqAADanW/Pvxx3fU21H225H9QXoKS+DtoKMJvCl+a2HwBL0Pvh4H7ai46Y3eXq9FGE/HHyeQdQjgZQTtQAQZKZIMmsx4ci332+qAHS0DdRnLeOR3Fu0tAXbYD8afM3vyY0Lx+H9Ng6tz5WrRt6GZJefsiX5S/uDtC3ATGCqqu+dWXXGPnzzV/cCaAdT74AAAAAAAAAAKE3vq7kxKqCU7EAAAAASUVORK5CYII=","neo_search":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAACDklEQVR4nO3aPUoDQRjG8TcxVazSmyIQEHICIUXAxiPYCEHBE1i4R4iFJzCNkMYj2ARSCJ4gIGywMFcwnazVbj7YzG6yO3l3M/8fCMFRn9lnw2RnUAQAAAAAAAAAAJTXYuoFi6kXxI1VDz0ZAMXBAgA4rBa+8P352iNCu31WOeREXM8/dtr9aucXVVVkWc5w1oiK2SzMJtfzj512v9r52uqdQaXeGWxf8Hx/Hnjvv8Hm96zPjPzUfH8erH5pz2cX2v3mka/df5Z80yFgtAUYXJ0aH4m+Hq93Cj1/etvpEcv1fJPwhvd6XRERmUw+xPfnwd/Lw0HyRbJff1K/Rc7X7j9rvunTPzoEXF1VtFY4l/OTDGeN6LXpxheVdr9Z87X7t5VfFZG1fVFYTtwhyeXoc+sfMo0lSZtvi/b1p3E7vkv8GdtzSJMTN5b3/dXI1+7fVn60BYgrZDH1AuPhQY6S8sOLG99cxP5+0njWfG0n988io+7ydUmEHWqduueVr92/rfzEUhZTL/h5/d47IOteyPX8cO+7edPTPgbmlb+PZr9l3H+WKV+7f1v5NdOgiEiWN38eXM8Pxd3wZr9VmPnF0Z5bnvna/dvKT706aZ6Ck789f9ubwJXr187X7j9rPv8KXHLan7Ku0+7/oPnhKhS3GpnGyCef/GLm8wQAAAAAAAAAAAAAAAAAAAAAAEC5/AONwFV1UOdRegAAAABJRU5ErkJggg==","neo_shock":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAABh0lEQVR4nO3aMW6DMBSAYVxlag+C1BNk7tIjsPQecIRwjy4cIUvnniASB0lWd7LkRoDBdvJs839LkBx4fhZ+eiCqCgBKdbt0euoYQFW9SE+gdBQgpIwCAOwYBQAAHoVHACDA2DZ6bJvNG8ecxwYE5inpCbj4bH5b3Q+iOd4unX59P6n7YyAF2b0D+Pj+9RrzFdqB2BuezY/UHKQnkIvQTgRIUfIdQN0PyqeN9z3P5dkdSKjufN114SL/5fyz6wB+vo5eY7nb2oHU/aBi3vw+8WPF9o1P/u78VxcA6QWQYvLYa/6huvNVnz7fdrsWqeefXQcgLacORPrGk26/yd+dPwUgI/Y7hvtiszRGfOLPWV0hx7bRJshcAHv8ES3w2Da67gdlfteOxYq95f+x5iD9HQTxy47v7ADsCbgqiz1uzuNZGEgXjwAr2d3FMzsQ6ZeQxC87vrMASC/A1DWnrr00BiACUwSmisHSGOKQXn/ilxc/+S8BAQAAAAAAAAAAAAAAAAAAAADAP3/CXGHZ8sxBUgAAAABJRU5ErkJggg==","neo_shy":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAABd0lEQVR4nO3avW3CQBjG8UuUMhswQMQG7pBYIo2L1FmAGViAmoImS1hKxwYRA2QDeqeydEIG39l3fs55/7+GgpOf97Xuw1g4BwAAkNX1eGj9zxI8qQuADX2T/vXjUz7/ntUFYB7q3fd2ss89+e/1L1+ByK+k3fd6PLSqye/rajBxAqh3PzX17qvOftT/vz8BStr91BS7b0n6+jdxM/xFYHkCwDCrjz8AcFfw48Bl9x61g77tv5I+aljOV/eulrP/l5gLb09n19TV5DFjWc5X965ehLn6j3oN2tSV257OSQsgv/xsPyPFmDFy9R+1AIZChoqcynK+uveQDOXpO7b/wWOqO/pW6437/fkOuqg/dupRaDlf3fttLTGPISmy5+g/+DdAaAGxY8kvO9ufhE09PL6pK7dab9xl51rn0izCnP3zFmgB+UvKzlFLMW+BYE83mdQbUBG6m9B3Mx59R/6ys0uoIVe2iX+DAgAAAAAAAAAAAAAAAAb8AWiZeWhpKwOCAAAAAElFTkSuQmCC","neo_sleep_bubble":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASAAAAAgCAYAAACy9KU0AAABg0lEQVR4nO3ZMU7CUBwH4Ic6yeTO2MTEEzizcAQXV88gR8DBGziyeAQXZ05AYlI3riBrHUiTSgAppX1t830LIW3ye+3r+/e91xAAAAAAAAAAAACgpdbLaRa7DRw2iN0A6pOmqz8DMElGjfZ3zPz1cppd380G+W9TuUDYDP7px09W/L9dEPqcH4IZEESza7A3XYBi5u+jKLXLRewG9FmMtz77FZdlsdvCxtWxJ349P5TqtNuX97Ouu7uWf/n0Gt6+b8JsMhyk6Sqruv9RNj+ETQHMc6sWwq7l7+r/KntCXXv+upLf2xlQG2Yfs8kw2uZnceDn96HJTeC68sfzxUnHcjak2+XoGRDlJMloEGPgb7chRm5b8nPn/BI2ni/C5+N96WPsVqoA5W+YQx1w6HhVZfLrePjLXv+529Cl+98WffocH/v+15H/b4ecsvYvqroWlS+/an6V4tOH629zfm/3gCDX9ZlPnx3dMX3dhZcvX368fDMgAAAAAAAAAAAAAAAAgPb7BfOeOOA584dVAAAAAElFTkSuQmCC","neo_sleep_cap":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAABe0lEQVR4nO2ZLw7CMBjFC0HBFZAkJJwAjeEIGCQ3QDCPGWfAYjgCBs0JSEgm51HgyBCkrCwra+mfb3TvZ8jSbq+v7yvtgDEAQHNpUQ8A5CRJmonXg0Ef+TSRYiG4BBVWgHoVJkma+dREAUjwHQTXFK996NeyAJq2CilxbvJ+jjLGGOuOYm2tEFahiX8fdGQNJhMRHW7CvetfxmUtfN0AbGja8G+LKv/SAuAToRLEp+GceNprxepjfcOLj3/qhuI7ANv+TdHx/3ViZeHLDIvE0563r7xvAfjU86Fdhol/aYeyLUDFuKqwCVQBhOhfeaC6P064OLxRBhCqf+kZoMhju1Tt6oRXAFelvgsHbw+h+lcuAGqoA6DGlf+2k6eCv0GrACa7E5vsTj+3/zsh+q/cJy6rmdE/U8PN3spefFnNMj65x/m4tI/YblPX5P66+699AUDfrX7lIZA/QHcgtiqfmtD91/4tIPQAqmi6fwAAAAAAAAAAAAAAAADGPAHXqQMOj4N33gAAAABJRU5ErkJggg==","neo_sleep_jelly":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAABU0lEQVR4nO2XQQrCMBBFo3gLXQrSG7gTeoluvIdn8B7deIlCd95AhC7bc9SFRFqRdpJ2nGnyHwiRBP//mUyCxoCoWUkbALxUVd12v+/3u17NcQAYGdv8f3uR1Bejquq2+5HyIKFL0Wc9EegA+c5TUQPNHcCtK337jMF+GtABuonmCQAA/MC5I5+XbPAtO1xvQXd5aPnJZseCf8O1EVIFCDU/abFreF8zc3qQ1Nbggaq99rPzX3wK4Fs0jXDmdzoAaX43aX73nl86IebfUBduk5MpzsNrivPxs7Z5lJOM/cJurtVxnZ9CqPnJN0DzKHvvytCYI/y7AMfBcHZ+m5xm1489vzGm/65QxnPq2t91HXN4cRnPpcmVn/wESGI77HnJWpdxKHznod5ELGakbgEN+iFmX8TfQKCEEDtgCdoa9FUQ8ybEnB0AAAAAAAAAAAAAADCVF4L1mOYIFoiSAAAAAElFTkSuQmCC","neo_spin":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAAAuklEQVR4nO3Yyw3CMBAFwEAz6YMmKIUa6CMXOqEFqoETF4SIHdv4k5mrI+/bSNY6mSYAAAAAAAAAgGEcQh98XM7PmI3n6y147x7qx2SoWbuFDD31f9wWB8YQfQBOy33TWm6t5KhZs5bW3m9KHhOAXVu9J8XevT6l3gdr10/JkqN2C/3X/P4o3b8JwK75C1QgQ09/QUpk6Kl/EwBCvU/ht9P4a22U+mv7/6u2/vP1bwIAAAAAAAAAAMAYXlOYinhl+fFzAAAAAElFTkSuQmCC","neo_surf":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAAAgCAYAAABEmHeFAAACKElEQVR4nO2ZsU7DMBCGnSpiABZG1DIRqSpPwIBUiYWNtQtSGZgQezsgFhjaF2BiAImlj9CFmSdAqhS2CthYaNcwIEepcRPHycVJ/H9SZV3O57vfrq24ZQwAAAAAAAAAAAAAAAAAAAAAUDyzQS+YDXpBUXFlA/pp9bt6ZRVPHRYzC9BPo195A6QtoD2eOKp9fX++MrbntZRjiwL6afSb1u6aLiBtzuPnV/Zydpjal4TJeTCp3/T6p82Xt/6G57Wc6EelAB2fLu3xxElzmurGqc5D3fRXaf35F1yWR/Sp6m/kXTA1cTtc9/SvErbqb3a6oT6Zzqiv2ekqj5u4Q7JePvJ6F6R8B48D+un1q7yGUel3VQugxtTFrwzaTeZlzPwcmNTuJhXAd5KpE4iapMmvu37G7F7/ytwB+IRG2+hH1qdOQH8J9PNTQHYaxPmQH/nLmr/U/wQv34b/xCz7f894q+LbPBhV8kSEfnr9ax3D6SK42btNU+9aPjaulC86w+lipfjRyZbz83ivdap8HZ1myitbAB3SfAFN6ZfVUcT6y/SKfXT1b59fJmoPO0QLudj/Zg/vO2Gn688nnfzsbre/1seFxuWVPRMniMfLYuPyRuOT8uahXyWvCf3iOLKxilp/WW7q9XZ8fx6oDCRDtQjEZoulrKMK80GZxxF3IAA2UZmfQQGgABsAWE1DvCTAhm2THd6q0aK1sQ0RH8CGbYVdmkJgwzZgA2A1v189n4SRlA4UAAAAAElFTkSuQmCC","neo_toast":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAACCUlEQVR4nO3ZwW3CMBSAYVP11BU6AGon4FaJJbiwB4xQxqjEhSWQemMCKk49VF2Ba3qoLFnBMTa282zzf1JViTh55uHYyfNEoSrn47pTSqmn1/dJ/zPNPAa4PEh3AP7MG71/0wO3YAIA7hgTQIFKXt3Px3VXcv8Q5lG6A4g31jt//xWEWkP9mAAKYhb4bMW+ktXWX/zjxypQqavr0G4DuxD1ogaAqgzVIMaqTUjHT40JoECsoHZD26BjbY9Kx88huAYw9K431jugdPyaxb5akFt5qcd/0AQwVAUeqzosHV/SabUIWlmmm93FANHFxRbzcw9yjH/vhrEDMJZ0fE3qCUR///n2oPbLmbWNecz2/WNufun8Ez9PfLYBPZjJ//n4vvhs6PNck9CtUkxOvhMQ6kAR0NN8e8jSFmFcuR0j79LxUwuaAObbw9UE5EyCZPz9cuZ17dSr4Gm16MynCte1zWP981qgc2v7HVzHWoqfevxffSSMHUSxj8HS8XUfQm5s3TZV7Jjza8+/jv/88qZ+vz69zjHbthL/VtfiUwNw8F15+3RbfX7MINDnShehpPnefKFta4mfC7sACWOW1JcW8k/8/PEpAjpMN7tJ7OqdaiDo65j/zT9bGyApPQvZZiPXsRbi+1xfsg+t55/4eeLzBFAR1wrP6g8AAAAAAAAAAAAAAAAAAAAAd+MPI9gd0CU9UaAAAAAASUVORK5CYII=","neo_type":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAABNklEQVR4nO3ZvW3CQBgG4CNKxQQUKZEiMUMqBkibUcIIZA+atMxAwQRIkShTZAJa0kWKFGR/57+z8zwttt97dcfpDCkBAAAAAAAAAAAAACM0q3vhx+vLNfLgx7f32s8eA/31j1zfdv+u8u/zhtOty2lzna+2vwoMPQFN/dUpcq3+4+5fqrvoDevdMeuziPlqO7ucNqEJ70tO/8jiT0n/kvsPre3vX3gD6MutBdPHBtS2yOKvukf/4fqvd8fK/FLn4JbKiTmfPxvtxMvlQ6OjmHz58rvLL/YEMKUjYE4X/afTv2SNNoDFYZ8Wh31bY/lR952xq/y66uZH32n1n1b/kvOLPAHkvDOWLvojWJdjGcJ/71+qRn8Dfj09tzUO+fLlD5Bf5AkA6IcNAAAAAAAAAAAAAABG6RsF09Z2hHBZgQAAAABJRU5ErkJggg==","neo_type_kb":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAABQklEQVR4nO3YO05CQRQG4PGxDClISNyCiQUJm7AxoXIFFq7BwhXY0rgJa7ZgQuk2DFYkhAS5j5Fz5873NRT38d8zM1zOkBIAAAAAAAAAAAAAUKCLpid+vTxs29z49vWj8b1LUHv9tYue///Kv+72OOcXPQHRouuvPX+sLttesFitOx0bi9rrJ1bu9df6BRCt9i9gdP015y9W65P5pa3Bk1uAw9br8/Hu6Ln7x3bXRbViufKj62/b+g7FWOrfz/9r7g+Pl7L+Bv8fQNcBGKvoF1D0+JfyA1SK4rYAQD5eAFCxo+3RZvOdde81m920asV2+T/vzymllK6e3kLyczl3/uG41Tb+uerPZaj5JzuA+fy+12dfk+U0TZbTsPzo+rvm7satr1LHP1f9pc5/0/zBdwDy5cs/fz4AAAAAAAAAAABQgl/EOQT54KM3HQAAAABJRU5ErkJggg==","neo_write_print":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAAB10lEQVR4nO3ZQU4CMRTG8WJceQVdkhg9AQmLJl7CDfeQI+g93HgJklmYeAKMCUu8AltcTdKYyXQ6TPvem/5/KyPI9z2EtgPOAajWQroAMMbhcDx3/X65vFPzmpbuOCT/qkQRIAfv1877tXSNXtIdY/nXBbtgBqR3tVDTfJaOTCbdMZbPCQDJpHe1sEcup/22c6FLNbZjqXxOAEZJ7sTSu1pLS48+0h1j+SwAhrWre+kXmfdr8Rd228O5aedvd96bx9dF+PPYx0vtWDpfzSemVmi5BpbqUcv8p/32fMkbz0o+nwGMUMM1cCy35vnnxOwJgB2Q+TX0sM70CUBqJ9Ky8zC/jpOIZYNXy5+X56SvJe7fPiZfiaU6aJhdskft80tn58w3dwJ4ev+a5D5WcrX0qH3+uUpeAPqe3BJP/G6zinbYbVazydXSo/b5w8cfc5vWfJMngL5/cOwFYi1XS4/a5w+zux6/7zbN+dHrhNRrj/+muBaS6qBhdsketc8fZt8+ePf73Qz6m/C+lz4HufPNnQAACUPffKn3lc7nWwDFuVp61D6/dHbOfE4AAIZpV6Gu1ajvtjl00DC7ZI/a55fOzpXPCQAAAAAAAAAAAAAAAAAAAAAAAFv+AKNnvAqoy2NQAAAAAElFTkSuQmCC","neo_write_toast":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAAgCAYAAAD9qabkAAACeUlEQVR4nO3aTWrjMBTAcXmYVa+QwGwMZXqCQheGXKKb3mIW7RHaM8w2m16i4EUhJ2gpeFOIr9Dd4FkMGtSMrEgjyc9y/j8IbW3ZT1H08SK3UihG1+0H8++6Xleu48AxX6UrgDBNc6WUUqptn/85fngMfzBBjmMCKMzYIGfwu41NnKeOCWCGPl7uhrOLe+sqNbbST9HBS15JGfh2X6QrgDC2jlzX66rv36u+f69yD8qmufo72ZSkxDpPgQxgRj5e7gallDq7uK/M380y0qmsLW4JmQEZAIqhB//cdN1+WK2+DV23H8xBr4/rcznjm69ccU4JGQCCSG9CSmZAS3wMyx7ADI1tAM7B2B7AVN+x2/ZZNJ13vf8S9xmCMgDpGVA6fulcTxd8mO1a1+tP56bMACQnAMkMKEf/D/4K4PpHFNvx1KTjS3m7vQ76znv+8PipE+jBHzsJjJmq/aU/X9dj2Cnqlrr/e3eE2A4YSzq+UrIZiH7/m+1OPd1cWsuY52zvP2bwS7c/8fPEZxPQg278Xz9/BB3PMQnFSLHy+05AKAObgJ42212Wsgjjatsp2l06fmpBE8BmuzvaADkbQTL+082l171Tr4Jvt9eDmf657m2eO7xuCXTb2j4H17klxU/d/4+mhLGdKDYNlo6v6xAysHXZVLFjri+9/XX81fdG9a+t1zVm2aXE/1/H4rMH4OC78h7SZVPsBehrpTehpPkOvtCypcTPhacACWPOqS5LaH/i54/PJqDD+cNjFbt6p+oI+j7mT/NlKwMkpWch22zkOreE+D73l6zD0tuf+HnikwEUxLXCs/oDAAAAAAAAAAAAAAAAAAAAwMn4DUBuNRBbtmWlAAAAAElFTkSuQmCC"};
const SPR_CFG = {"ai_charge":{"fps":3.33},"ai_drag":{"fps":8.33},"ai_error":{"fps":11.11},"ai_happy":{"fps":9.09},"ai_idle":{"fps":3.85},"ai_land":{"fps":7.69},"ai_look":{"fps":3.33},"ai_read":{"fps":2.86},"ai_search":{"fps":3.85},"ai_sleep":{"fps":2.0},"ai_talk":{"fps":4.55},"ai_tap":{"fps":6.25},"ai_tool":{"fps":6.67},"ai_type":{"fps":9.09},"ai_walk":{"fps":7.14},"ai_wave":{"fps":6.25},"ai_write":{"fps":4.0},"neo_angry":{"fps":8},"neo_bash":{"fps":5},"neo_bash_err":{"fps":5,"loop":false},"neo_bash_hack":{"fps":8},"neo_bash_npm":{"fps":4},"neo_bash_test":{"fps":5},"neo_confused":{"fps":3},"neo_dock":{"fps":8,"loop":false},"neo_done":{"fps":7},"neo_drop":{"fps":8,"loop":false},"neo_edge":{"fps":3},"neo_edge_angry":{"fps":8},"neo_edge_bash":{"fps":4},"neo_edge_confused":{"fps":3},"neo_edge_done":{"fps":6},"neo_edge_err":{"fps":4,"loop":false},"neo_edge_happy":{"fps":6},"neo_edge_idle":{"fps":3.6},"neo_edge_listen":{"fps":4},"neo_edge_look":{"fps":3.33},"neo_edge_sad":{"fps":3},"neo_edge_search":{"fps":4},"neo_edge_shock":{"fps":8,"loop":false},"neo_edge_shy":{"fps":4},"neo_edge_sleep":{"fps":2},"neo_edge_sleep_bubble":{"fps":3},"neo_edge_sleep_cap":{"fps":2},"neo_edge_think":{"fps":3},"neo_edge_toast":{"fps":5},"neo_edge_type":{"fps":6},"neo_edge_type_kb":{"fps":6},"neo_fling":{"fps":8,"loop":false},"neo_happy":{"fps":6},"neo_jelly_full":{"fps":8,"loop":false,"hold":[1,1,1,1,1,1,1,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1.6,1,1,1,1,1,1,1]},"neo_listen":{"fps":4},"neo_paint":{"fps":4},"neo_poke":{"fps":8,"loop":false},"neo_sad":{"fps":3},"neo_search":{"fps":4},"neo_shock":{"fps":8,"loop":false},"neo_shy":{"fps":4},"neo_sleep_bubble":{"fps":3},"neo_sleep_cap":{"fps":2},"neo_sleep_jelly":{"fps":2},"neo_spin":{"fps":8},"neo_surf":{"fps":6},"neo_toast":{"fps":6},"neo_type":{"fps":6},"neo_type_kb":{"fps":6},"neo_write_print":{"fps":5},"neo_write_toast":{"fps":6}};
async function selectedPack() {
  const id = settings.pet.packId;
  if (id !== 'whale') return readPetPack(id);
  const pack = builtinWhale();
  if (!pack) throw new Error('未打包内置宠物素材');
  return pack;
}
async function buildSpr() {
  activePackMeta=null;
  skinCanvas=LEGACY_CANVAS;
  sprSrc='';sprErr='';
  if (settings.pet.packId !== 'clawd') {
    try {
      const pack = await selectedPack();
      skinCanvas = pack.canvas;
      activePackMeta = pack.meta;
      sprSrc = settings.pet.packId === 'whale' ? 'builtin-whale' : 'petpack';
      return pack.spr;
    } catch(e) {petPackError=String(e);}
  }
  if (!skinNeo()) return {};
  const dir = CFG_DIR + '/sprites';
  let names = {}, fsOk = false;
  try { const r = await Tools.Files.list(dir); ((r && r.entries) || []).forEach(function (e) { names[e.name] = 1; }); fsOk = true; } catch (e) { }
  if (!fsOk || !names['ai_idle.png']) {
    fsOk = false; names = {};   // 文件工具不可用：退回内联素材
    for (const k in SPR_DATA) names[k + '.png'] = 1;
  }
  let cfg = {};
  try { cfg = JSON.parse(await readText(dir + '/sprites.json')) || {}; } catch (e) { cfg = {}; }
  if (!fsOk) cfg = SPR_CFG;
  skinCanvas = parseSkinCanvas(cfg._canvas);
  const v = Date.now(), out = {};
  for (const k in NEO_MAP) {
    const arr = [].concat(NEO_MAP[k]).filter(function (f) { return names[f + '.png']; }).map(function (f) {
      const c = cfg[f] || {};
      return { src: (!fsOk && SPR_DATA[f]) ? SPR_DATA[f] : ('sprites/' + f + '.png?v=' + v), fps: +c.fps || 4, loop: c.loop !== false, hold: c.hold || null, frameWidth: skinCanvas.width, frameHeight: skinCanvas.height };
    });
    if (arr.length) out[k] = arr;
  }
  sprSrc = fsOk ? 'fs' : 'inline';
  sprErr = Object.keys(out).length ? '' : ('no usable sprites (fsOk=' + fsOk + ', names=' + Object.keys(names).length + ')');
  return out;
}

const DEFAULTS = {
  formatVersion: 1,
  pet: { packId: 'clawd', visible: true, sizeDp: 110, x: -1, y: -1, startMode: 'mini:right', skin: 'neo', hitScale: 1,
         miniHide: 0.42, miniTrigger: 0.18, longPressMs: 600, doubleTapMs: 300,
         sleepAfterMin: 5 },
  chat: {
    chatId: '',
    boundTitle: '',             // 当前对话标题，与新建时的默认标题分开
    chatTitle: '😋 Clawd',      // 手动新建时用的标题
    followLatest: true,
    hideUserMessage: false,     // 在对话里隐藏用户这条消息
    notifyReply: false,         // 回复完成发系统通知
    roleCardId: '',             // 可选：指定角色卡
    senderName: '',             // 可选：发送者显示名
    timeoutMs: 180000
  },
  bubble: {
    widthDp: 240, maxHeightDp: 320,
    anchorTop: 0.54,           // 气泡贴到 Clawd 头顶：头顶在画布里的高度比例（越大越往下贴）
    anchorBottom: 0.88,        // 放到下方时：脚底在画布里的高度比例
    maxVisible: 2,             // 同时最多显示几条
    gapMs: 1200,               // 下一条冒出前的基础间隔
    typeCharMs: 130,           // 按当前这条字数追加的阅读时间（每字）
    maxGapMs: 8000,
    segmentMs: 2500,           // 全部冒完后的停留：基础
    perCharMs: 60,             //                  + 每字
    maxSegmentMs: 12000,
    maxSegmentChars: 40,       // 单条过长再切（聊天感：短一点）
    lingerMs: 1000
  },
  filter: {
    stripTags: true,           // 去掉 <xxx>...</xxx> 及自闭合标签
    stripCodeBlocks: true,     // 代码块替换成「（代码已省略）」
    stripMarkdown: true        // 去掉 ** __ # > 等标记
  },
  watch: {
    enabled: true,             // 跟随 Operit 对话状态（思考/打字/调工具/完成/出错）
    scope: 'bound',            // 'bound' 只看绑定的对话；'all' 所有对话
    toolDetail: true,          // 按工具类型换动作（终端=调试、搜索=看书…）
    busyAt: 5,                 // 一轮调用工具达到几次 → 手忙脚乱
    crazyAt: 12,               // 达到几次 → 脑子冒烟
    celebrate: true,           // 回复完成时开心一下
    minDwellMs: 1500           // 每个工作动作至少停留多久再换
  },
  link: {
    moodlet: true,             // 读到 <silent mood="..."> 就做对应动作
    tag: true,                 // 读到 <clawd anim="...">话</clawd> 就做动作并冒气泡
    tagSay: true,              // <clawd> 里的话要不要在桌面说出来
    tagPrompt: true,           // 告诉 AI 有 <clawd> 标签可用（范围同 watch.scope）
    promptMode: 'attach',      // attach = 附件挂在用户消息上并落盘（只挂一次）；system = 每次临时拼进系统提示词（不落盘）
    animMs: 3500               // 联动动作播放多久
  },
  idle: {
    variety: true,             // 发呆时随机换小动作
    gapSec: 60,                // 大约多久换一次（实际 0.7~1.5 倍随机）
    lowBattery: true,          // 电量 ≤ 20% 且没充电时变没电样
    music: false               // 发呆动作里加入戴耳机摇摆
  },
  poke: {
    lines: ['干嘛戳我！', '哼。', '嗯？', '在呢在呢', '再戳就生气了…', '😋'],
    rapidLines: ['别戳了别戳了！', '头好晕…', '我要报警了'],
    rapidCount: 4
  }
};

// ==================== 状态 ====================
let Host = null, ctx = null, hostReady = false, hostError = '';
let settings = null;
let pollTimer = null, initPromise = null, started = false;
let initStage='not_started', initError='', initAt=0;
let lastTickError = '';
let lastEvent = null;
let chatFail = '';          // 最近一次发消息失败的原因（clawd_status.chatFail）

let speech = { queue: [], timer: null, current: null };   // 气泡分段播放
let busy = false;           // 正在等 AI 回复
let pokeWindow = [];        // 最近戳的时间戳
let lastReply = { text: '', segments: [], at: 0 };
let draft = '';

// ==================== 小工具 ====================
function deepMerge(a, b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return b === undefined ? a : b;
  const out = (a && typeof a === 'object' && !Array.isArray(a)) ? Object.assign({}, a) : {};
  for (const k in b) out[k] = deepMerge(out[k], b[k]);
  return out;
}
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function readText(p) {
  try {
    const r = await Tools.Files.read(p);
    return typeof r === 'string' ? r : (r && r.content) || '';
  } catch (e) { return ''; }
}
// 写失败不再静默：按路径记下最后一次错误，clawd_status 里能看到
const writeFails = {};
async function writeText(p, s) {
  try {
    const r=await Tools.Files.write(p, s, false);
    if(r && r.success===false)throw new Error(String(r.error||r.message||'write failed'));
    delete writeFails[p]; return true;
  }
  catch (e) { writeFails[p] = String(e); return false; }
}
function writeFailsStr() {
  const ks = Object.keys(writeFails);
  if (!ks.length) return '';
  return ks.map(function (p) { return p.replace(CFG_DIR, '~') + ': ' + writeFails[p]; }).join(' | ');
}
async function ensureDir(p) { try { await Tools.Files.mkdir(p, true); } catch (e) { } }

// State files live in the Operit app-private directory, not the shared asset
// directory. Legacy files are read-only migration sources; never overwrite them.
const NOT_EXIST_RE = /not exist|no such file|enoent|不存在|not found/i;
let settingsState = 'unloaded', settingsSaved = 'not yet';
let statsState = 'unloaded', statsSaved = 'not yet';
let migrateInfo = '';
const stateMigration = {}, migrationAttempted = {};
function stateObject(raw) {
  const o=JSON.parse(raw);
  if(!o||typeof o!=='object'||Array.isArray(o))throw new Error('Expected JSON object');
  return o;
}
async function privateRead(name) {
  if(!hostReady&&!(await ensureHost()))throw new Error(hostError||'Native host unavailable');
  const r=JSON.parse(String(Host.callStatic('readPrivateState',ctx,name)));
  if(r.state!=='loaded'&&r.state!=='absent')throw new Error('Invalid private read response');
  if(r.state==='loaded'&&typeof r.text!=='string')throw new Error('Invalid private state text');
  return r;
}
async function privateWrite(name,raw,onlyIfAbsent) {
  if(!hostReady&&!(await ensureHost()))throw new Error(hostError||'Native host unavailable');
  const r=JSON.parse(String(Host.callStatic('writePrivateState',ctx,name,raw,!!onlyIfAbsent)));
  if(r.state!=='saved'&&!(onlyIfAbsent&&r.state==='exists'))throw new Error('Invalid private write response');
  return r.state;
}
async function legacyRead(name,oldest) {
  const p=(oldest?LEGACY_DIR:CFG_DIR)+'/'+name;
  try {
    const r=JSON.parse(String(Host.callStatic('readLegacyState',name,oldest)));
    if(r.state==='loaded')return {raw:r.text,source:oldest?'com.clawd.desk':'clawd_pet'};
  } catch(e) {}
  try {
    const r=await Tools.Files.read(p);
    if(r&&r.success===false)throw new Error(String(r.error||r.message||'read failed'));
    const raw=typeof r==='string'?r:(r&&r.content)||'';
    if(raw)return {raw,source:oldest?'com.clawd.desk':'clawd_pet'};
    return {error:'absent or unreadable'};
  } catch(e) {return {error:NOT_EXIST_RE.test(String(e))?'absent or unreadable':String(e)};}
}
async function readState(name) {
  let r;
  try {r=await privateRead(name);}
  catch(e){return {state:'read-error: '+String(e)};}
  if(r.state==='absent'&&!migrationAttempted[name]){
    migrationAttempted[name]=true;
    const errors=[];
    for(const oldest of [false,true]){
      const old=await legacyRead(name,oldest);
      if(!old.raw){errors.push((oldest?'oldest':'legacy')+': '+old.error);continue;}
      try {stateObject(old.raw);}
      catch(e){errors.push(old.source+': invalid JSON');continue;}
      try {
        const saved=await privateWrite(name,old.raw,true);
        r=await privateRead(name);
        stateMigration[name]=saved==='saved'?'migrated from '+old.source:'private state already exists';
        // Preserve legacy sprite migration (best effort, no deletion).
        if(saved==='saved'&&oldest&&name==='settings.json'){
          try {await Tools.Files.copy(LEGACY_DIR+'/sprites',CFG_DIR+'/sprites',true);}catch(e){}
        }
      } catch(e){stateMigration[name]='migration failed: '+String(e);return {state:'read-error: '+String(e)};}
      break;
    }
    if(!stateMigration[name])stateMigration[name]='no readable legacy data; originals left untouched ('+errors.join('; ')+')';
    migrateInfo=Object.keys(stateMigration).map(k=>k+': '+stateMigration[k]).join(' | ');
  }
  if(r.state==='absent')return {state:'absent'};
  try{return {state:'loaded',value:stateObject(r.text)};}
  catch(e){return {state:'bad-json: '+String(e)};}
}
function stateBlocked(s){return s.indexOf('read-error')===0||s.indexOf('bad-json')===0;}
async function writeState(name,value){
  const key='private/'+name;
  try {
    await privateWrite(name,JSON.stringify(value,null,2),false);
    delete writeFails[key];return true;
  }catch(e){writeFails[key]=String(e);return false;}
}
async function loadSettings() {
  const r=await readState('settings.json');
  settingsState=r.state;
  // 旧版只有 chatId。必须先判断原配置是否包含跟随选项，再合并默认值。
  const saved = r.value || {};
  const chat = Object.assign({}, saved.chat);
  if (String(chat.chatId || '').trim() && !Object.prototype.hasOwnProperty.call(chat, 'followLatest')) {
    chat.followLatest = false;
  }
  settings = deepMerge(DEFAULTS, Object.assign({}, saved, {chat}));
  if (!settings.pet.packId || settings.pet.packId === 'default') {
    settings.pet = Object.assign({}, settings.pet, {packId:'clawd'});
  }
  return settings;
}
// ==================== 像素素材：首次运行（或升级）时从包里释放到 CFG_DIR/sprites ====================
const SPRITE_VER = '1.0.1-petpacks';
const SHIP_SPRITES = ["ai_charge", "ai_drag", "ai_error", "ai_happy", "ai_idle", "ai_land", "ai_look", "ai_read", "ai_search", "ai_sleep", "ai_talk", "ai_tap", "ai_tool", "ai_type", "ai_walk", "ai_wave", "ai_write", "neo_angry", "neo_bash", "neo_bash_err", "neo_bash_hack", "neo_bash_npm", "neo_bash_test", "neo_confused", "neo_dock", "neo_done", "neo_drop", "neo_edge", "neo_edge_angry", "neo_edge_bash", "neo_edge_confused", "neo_edge_done", "neo_edge_err", "neo_edge_happy", "neo_edge_idle", "neo_edge_listen", "neo_edge_look", "neo_edge_sad", "neo_edge_search", "neo_edge_shock", "neo_edge_shy", "neo_edge_sleep", "neo_edge_sleep_bubble", "neo_edge_sleep_cap", "neo_edge_think", "neo_edge_toast", "neo_edge_type", "neo_edge_type_kb", "neo_fling", "neo_happy", "neo_jelly_full", "neo_listen", "neo_paint", "neo_poke", "neo_sad", "neo_search", "neo_shock", "neo_shy", "neo_sleep_bubble", "neo_sleep_cap", "neo_sleep_jelly", "neo_spin", "neo_surf", "neo_toast", "neo_type", "neo_type_kb", "neo_write_print", "neo_write_toast"];
let spriteInfo = '';
let sprSrc = '', sprErr = '';   // sprSrc: fs | inline；sprErr: buildSpr() 为什么拿不到素材
async function copyOver(src, dst) {
  try { const r = await Tools.Files.copy(src, dst); if (!(r && r.success === false)) return; } catch (e) { }
  try { await Tools.Files.deleteFile(dst); } catch (e) { }
  await Tools.Files.copy(src, dst);
}
// ==================== 相册污染 ====================
// 素材释放到 /sdcard/Download/Operit/plugins/clawd_pet 会被 MediaScanner 索引，
// 相册里就多出一堆序列帧/图集。原生宿主会往这些目录写 .nomedia 并触发一次重扫，
// 把已经入库的条目一起删掉（只写 .nomedia 的话旧条目会一直留）。
let galleryState = 'not tried';
async function hideGallery() {
  try {
    if (!hostReady) { galleryState = 'skipped: host not ready'; return; }
    const r = String(Host.callStatic('hideFromGallery', ctx, CFG_DIR) || '');
    galleryState = r || 'ok';
  } catch (e) { galleryState = 'fail: ' + String((e && e.message) || e).slice(0, 120); }
}

async function ensureSprites(force) {
  const dir = CFG_DIR + '/sprites';
  await ensureDir(dir);
  if (!force && String(await readText(dir + '/.pkgver')).trim() === SPRITE_VER) { spriteInfo = 'ok ' + SPRITE_VER; return; }
  let n = 0; const fail = [];
  for (const f of SHIP_SPRITES) {
    try { await copyOver(await ToolPkg.readResource('spr_' + f, f + '.png', true), dir + '/' + f + '.png'); n++; }
    catch (e) { fail.push(f); }
  }
  try {   // 合并而不是覆盖：保留用户自己加的素材配置
    let shipRaw = '';
    try { shipRaw = await readText(await ToolPkg.readResource('spr_json', 'sprites.json', true)); } catch (e) { }
    const ship = shipRaw ? (JSON.parse(shipRaw) || {}) : {};
    let cur = {}; try { cur = JSON.parse(await readText(dir + '/sprites.json')) || {}; } catch (e) { cur = {}; }
    delete cur._canvas; // bundled sprites replace all shipped frames
    for (const k in ship) cur[k] = ship[k];
    await writeText(dir + '/sprites.json', JSON.stringify(cur, null, 1));
  } catch (e) { fail.push('sprites.json'); }
  if (!fail.length) await writeText(dir + '/.pkgver', SPRITE_VER);
  spriteInfo = 'copied ' + n + '/' + SHIP_SPRITES.length + (fail.length ? ' fail: ' + fail.join(',') : '');
  // 「释放动作做过」不等于「素材可用」：没落盘就说清楚现在吃的是内联素材
  if (fail.length || writeFails[dir + '/sprites.json'] || writeFails[dir + '/.pkgver']) spriteInfo += ' | 未落盘，改用内联素材';
  await hideGallery();   // 刚释放的素材别进相册
}
async function saveSettings() {
  if (stateBlocked(settingsState)) { settingsSaved = 'blocked (' + settingsState + ')'; return false; }
  const ok = await writeState('settings.json',settings);
  settingsSaved = ok ? 'ok' : 'fail: ' + (writeFails['private/settings.json'] || 'unknown');
  if(ok)settingsState='loaded';
  return ok;
}

// ==================== 宿主 ====================
async function ensureHost(force) {
  if (hostReady && !force) {
    try { Host.callStatic('version'); return true; } catch (e) { hostReady = false; }
  }
  try {
    const src = await ToolPkg.readResource(DEX_KEY, 'clawd_host.dex', true);
    // 用带时间戳的副本加载，避开引擎对同一路径 loadDex 的去重（热更新 dex 时必要）
    let loadPath = src;
    if (force) {
      try {   // 热更新留下的旧 dex 副本：只留最新一个（可能正在用），其余删掉
        const r = await Tools.Files.list(CFG_DIR);
        const old = ((r && r.entries) || []).map(function (e) { return e.name; }).filter(function (n) { return /^\.host\.\d+\.dex$/.test(n); }).sort();
        for (const n of old.slice(0, -1)) { try { await Tools.Files.deleteFile(CFG_DIR + '/' + n); } catch (e) { } }
      } catch (e) { }
      const stamp = CFG_DIR + '/.host.' + Date.now() + '.dex';
      try { await Tools.Files.copy(src, stamp); loadPath = stamp; } catch (e) { loadPath = src; }
    }
    Java.loadDex(loadPath, { childFirstPrefixes: ['clawd_pet.'] });
    Host = Java.type(HOST_CLASS);
    ctx = Java.getApplicationContext();
    hostReady = true; hostError = '';
    return true;
  } catch (e) {
    hostReady = false; hostError = 'ensureHost: ' + String(e);
    return false;
  }
}
function nativeState() {
  try { return JSON.parse(String(Host.callStatic('getState', ctx))); } catch (e) { return { error: String(e) }; }
}
function agentWorkState() {
  try { return JSON.parse(String(Host.callStatic('getAgentWorkState',ctx))); }
  catch(e) { return {available:false,error:String(e)}; }
}
function evalPet(js) { try { Host.callStatic('evalPet', ctx, js); } catch (e) { hostError = 'evalPet: ' + e; } }
function evalBubble(js) { try { Host.callStatic('evalBubble', ctx, js); } catch (e) { hostError = 'evalBubble: ' + e; } }
function bubbleCall(evt, data) { evalBubble('window.bubble&&window.bubble(' + JSON.stringify(evt) + ',' + JSON.stringify(data || {}) + ')'); }
function petPlay(name, ms) { evalPet('window.clawdPlay&&window.clawdPlay(' + JSON.stringify(name) + ',' + (ms | 0) + ')'); }

// ==================== 跟随对话状态 ====================
// 「工作」是一个持续状态：设了就一直播，直到 setWork(null)
let curWork = null, workSince = 0, lastRuntimeAt = 0;
let watchInfo = { events: 0, nativeEvents: 0, fallbackEvents: 0, toolEvents: 0, unscopedTools: 0, last: null, ignored: 0 };
// The Android host owns the latest desired work state across WebView reloads.
// A successful bridge call is not an acknowledgement from the renderer.
function pushWork(name) {
  if (!hostReady) return;
  try {
    Host.callStatic('setAgentWork',ctx,name||'');
    watchInfo.workBridge='native';
  } catch(e) {
    watchInfo.workBridge='legacy_no_ack';
    watchInfo.workBridgeError=String(e);
    evalPet('window.clawdWork&&window.clawdWork('+JSON.stringify(name||null)+',1)');
  }
}
function setWork(name) {
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer=null; pendingWork=null;
  const v=name||null;
  if (v!==curWork) {
    curWork=v;
    workSince=v?Date.now():0;
    watchInfo.transitions=(watchInfo.transitions||[]).concat([{at:Date.now(),work:v,source:watchInfo.last&&watchInfo.last.source}]).slice(-24);
  }
  // Repeated values repair a lost push without resetting the dwell clock.
  pushWork(v);
}
let pendingWork=null,pendingTimer=null;
function packMotion() { return activePackMeta && activePackMeta.motion || null; }
function workDwell(name) {
  const m=packMotion(), state=name==='think'?'thinking':name==='juggling'||/^pack_juggling_/.test(name||'')?'juggling':name==='sweeping'?'sweeping':'working';
  return m && m.minDisplay[state] || ((settings.watch&&settings.watch.minDwellMs)|0)||1500;
}
function setWorkSoft(name) {
  const v=name||null;
  if (!v || v===curWork) { setWork(v); return; }
  const dwell=workDwell(curWork);
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer=null; pendingWork=null;
  const left=curWork?dwell-(Date.now()-workSince):0;
  if (left<=0) { setWork(v); return; }
  pendingWork=v;
  pendingTimer=setTimeout(function(){
    const next=pendingWork;
    pendingTimer=null; pendingWork=null;
    // Terminal events explicitly cancel this timer. Do not replay superseded work.
    if(next) setWork(next);
  },left);
}
function toolAnim(tool) {
  const t = String(tool || '').toLowerCase();
  if (/terminal|shell|exec|run_|code_runner|adb|ffmpeg/.test(t)) return 'debugger';
  if (skinNeo() && /visit|tavily|web|fetch|crawl|http|download/.test(t)) return 'surf';
  if (/search|visit|tavily|web|grep|find|query|read|list|get_|fetch|crawl/.test(t)) return 'reading';
  if (/draw|image|svg|paint|canvas|render/.test(t)) return 'designing';
  if (/write|create|edit|apply|delete|make_|move|copy|install|build|zip/.test(t)) return 'building';
  if (/workflow|package|skill|memory/.test(t)) return 'wizard';
  return 'typing';
}
function inScope(p) {
  const W = settings.watch || {};
  if (W.scope === 'all') return true;
  const bound = settings.chat && settings.chat.chatId;
  if (!bound) return p.slot === 'main';
  return p.chatId === bound;
}
function onChatRuntime(event, source) {
  try {
    let p = (event && (event.eventPayload || event.payload)) || event || {};
    watchInfo.events++;
    watchInfo.last = { at: Date.now(), source: source || 'chat_runtime', chatId: p.chatId, slot: p.slot, state: p.state, tool: p.toolName || '',
                       n: p.currentTurnToolInvocationCount | 0 };
    if (!settings || !(settings.watch && settings.watch.enabled !== false)) return;
    if (!inScope(p)) { watchInfo.ignored++; return; }
    lastRuntimeAt = Date.now();
    watchInfo.hist = (watchInfo.hist || []).concat([String(p.state) + (p.isActive === false ? '/off' : '')]).slice(-12);
    const W = settings.watch, n = p.currentTurnToolInvocationCount | 0;
    if (packMotion() && !source) { onDshNativeState(p); return; }
    // 有些情况下不会单独发 completed，而是 isActive=false：当作这一轮结束
    if (p.isActive === false && !/^(completed|idle|error)$/.test(String(p.state || ''))) p = Object.assign({}, p, { state: 'completed' });
    // 进入工具循环后（本轮已调过工具），不再切回「思考」，保持手上的活
    const inLoop = n > 0;
    const loopAnim = n >= W.crazyAt ? 'ultrathink' : n >= W.busyAt ? 'juggling' : null;
    switch (String(p.state || '')) {
      case 'processing': case 'connecting': case 'processing_tool_result':
        if (loopAnim) setWorkSoft(loopAnim);
        else if (!inLoop) setWorkSoft('think');
        // 循环中：保持当前工作动画不变
        break;
      case 'receiving':
        if (loopAnim) setWorkSoft(loopAnim);
        else if (!inLoop) setWorkSoft('think');   // 输出文字时只是在想/说，不打字（打字留给工具）
        // 工具循环里输出文字：保持手上的活不变
        break;
      case 'executing_tool': case 'tool_progress':
        const workAnim = loopAnim || (W.toolDetail !== false ? toolAnim(p.toolName) : 'typing');
        setWorkSoft(workAnim);
        break;
      case 'summarizing': setWork('sweeping'); break;
      case 'executing_plan': setWork('building'); break;
      case 'error': {
        const wasBash = curWork === 'debugger';
        setWork(null);
        if (hostReady) petPlay(wasBash && skinNeo() ? 'bash_err' : 'error', 3200);
        break;
      }
      case 'completed': case 'idle': {
        const was = curWork, longEnough = source === 'chat_message' || (workSince && Date.now() - workSince > 1500);
        setWork(null);
        if (pendingLink) { flushLink(); break; }   // 本条回复带了联动标签：只播它
        // Clawd 自己发的消息由 sendToChat 负责「开心 + 念回复」，这里不重复
        // 稍等一下：如果这条回复带了 <clawd>/moodlet 联动，就让联动动作说了算
        if (was && longEnough && !busy && W.celebrate !== false && hostReady) {
          setTimeout(function () {
            if (Date.now() - lastLinkAt > 2500 && !curWork) petPlay('happy', 2200);
          }, 700);
        }
        break;
      }
    }
  } catch (e) { lastTickError = 'runtime: ' + e; }
}

// Agent semantics and pack playback are separate. DSH tiers use known live
// conversations, never tool count; the fallback has no reliable subagent signal.
let agentAttentionUntil=0, nativeDshDoneTimer=null;
function agentAttention() {
  if (!hostReady || busy || settings.watch.celebrate===false) return;
  const m=packMotion();
  let anim='happy', ms=m&&(m.autoReturn.attention||m.minDisplay.attention)||2200;
  const b=m&&m.attentionBonus;
  if(b&&b.anims.length&&Math.random()<b.chance){
    const v=b.anims[Math.floor(Math.random()*b.anims.length)];anim=v.alias;ms=Math.min(600000,Math.max(ms,v.ms));
  }
  agentAttentionUntil=Date.now()+ms;
  petPlay(anim,ms);
}
function agentTierWorking(n) {
  const m=packMotion(), tiers=m&&m.tiers.working||[];
  const t=tiers.find(v=>n>=v.min);
  // The first tier and basic working action are equivalent in standard packs.
  return t?t.alias:'typing';
}
function cancelNativeDshDone(){
  if(nativeDshDoneTimer)clearTimeout(nativeDshDoneTimer);
  nativeDshDoneTimer=null;
}
function onDshNativeState(p) {
  const s=String(p.state||'');
  if(s==='completed'||s==='idle'||p.isActive===false||s==='error'){
    const other=Array.isArray(p.activeChatIds)&&p.activeChatIds.some(id=>id!==p.chatId);
    if(other&&settings.watch.scope==='all')return;
    const was=curWork;setWork(null);
    if(s==='error'){
      cancelNativeDshDone();
      const m=packMotion();petPlay('error',m.autoReturn.error||m.minDisplay.error||3200);
    }else if(s==='completed'&&was){
      cancelNativeDshDone();
      nativeDshDoneTimer=setTimeout(function(){
        nativeDshDoneTimer=null;
        if(!curWork&&settings.watch.enabled!==false&&packMotion())agentAttention();
        if(pendingLink&&!agentAttentionUntil&&!curWork)flushLink();
      },1500);
    }else if(!nativeDshDoneTimer&&pendingLink&&!agentAttentionUntil)flushLink();
    return;
  }
  cancelNativeDshDone();
  agentAttentionUntil=0;
  if(s==='processing'||s==='connecting'||s==='processing_tool_result')setWorkSoft('think');
  else if(s==='receiving'||s==='executing_tool'||s==='tool_progress'||s==='executing_plan'){
    const n=Number(p.activeConversationCount)||1, name=agentTierWorking(n);
    if(curWork==='think')setWork(name);else setWorkSoft(name);
  }else if(s==='summarizing')setWork('sweeping');
}

// Independent compatibility reducer. Message completion is a candidate, not a
// guarantee of an entire agent turn. Time never manufactures a success signal.
let toolLifecycleHookStatus='not_registered';
let fallbackWatch={turns:Object.create(null),active:[],seenUsers:[],seenDone:[],reaped:[],done:0,lastSweep:0};
function fallbackEnabled(){
  return !!settings&&!!settings.watch&&settings.watch.enabled!==false&&watchInfo.nativeEvents===0;
}
function fallbackScope(chatId){
  return settings.watch.scope==='all'||(!!chatId&&!!settings.chat&&chatId===settings.chat.chatId);
}
function fallbackActiveCount(){return fallbackWatch.active.length;}
function traceWatch(event,reason,p){
  const v=p||{};
  watchInfo.recentEvents=(watchInfo.recentEvents||[]).concat([{at:Date.now(),event:String(event).slice(0,64),
    reason:String(reason).slice(0,80),chatId:String(v.chatId||'').slice(0,128),tool:String(v.toolName||v.tool||'').slice(0,128),
    work:curWork,activeTools:fallbackActiveCount(),openTurns:Object.keys(fallbackWatch.turns).length}]).slice(-100);
}
function resetFallbackWatch(){
  fallbackWatch.turns=Object.create(null);fallbackWatch.active=[];fallbackWatch.reaped=[];
  fallbackWatch.done=0;watchInfo.activeTools=0;watchInfo.openTurns=0;
}
function openFallbackTurns(){return Object.keys(fallbackWatch.turns).filter(id=>fallbackScope(id));}
function recordFallback(source,state,p){
  watchInfo.events++;watchInfo.fallbackEvents++;
  watchInfo.last={at:Date.now(),source,chatId:String(p.chatId||''),state,tool:String(p.toolName||''),n:fallbackActiveCount()};
  watchInfo.hist=(watchInfo.hist||[]).concat([state]).slice(-12);
  lastRuntimeAt=Date.now();
}
function selectFallbackWork(name){
  // Working outranks thinking; when dropping back, respect the pack's minimum
  // display time. Never restart the current animation just because tick runs.
  if(pendingWork===name || (curWork===name&&!pendingWork))return;
  if(name==='typing'&&curWork==='think')setWork(name);else setWorkSoft(name);
}
function fallbackRefresh(){
  if(!fallbackEnabled()||busy)return;
  const now=Date.now(), active=fallbackWatch.active, ids=openFallbackTurns();
  watchInfo.activeTools=active.length;watchInfo.openTurns=ids.length;
  if(active.length){selectFallbackWork('typing');return;}
  // 1.5 s is DSH's finish debounce AFTER a completion candidate, not a timer
  // for guessing success. A subsequent start cancels an intermediate candidate.
  for(const id of ids){
    const t=fallbackWatch.turns[id];
    if(t.candidateAt && now>=Math.max(t.candidateAt,t.lastToolEnd||0)+1500 &&
       (!curWork||now-workSince>=workDwell(curWork))){
      delete fallbackWatch.turns[id];fallbackWatch.done++;
      watchInfo.completedTurns=(watchInfo.completedTurns||0)+1;
      recordFallback('chat_message','completed',{chatId:id});traceWatch('completion','message_candidate_confirmed',{chatId:id});
    }
  }
  const remaining=openFallbackTurns();watchInfo.openTurns=remaining.length;
  if(remaining.length){selectFallbackWork('think');return;}
  if(fallbackWatch.done){
    fallbackWatch.done=0;setWork(null);agentAttention();
    if(pendingLink&&!agentAttentionUntil)flushLink();
  }
}
function rememberKey(list,key){if(list.indexOf(key)>=0)return false;list.push(key);if(list.length>128)list.shift();return true;}
function onFallbackChatMessage(event){
  if(!fallbackEnabled()||busy)return;
  const p=(event&&(event.eventPayload||event.payload))||{};
  const name=String(event&&(event.eventName||event.event)||'');
  if(name!=='message_persisted'||!p.chatId||!fallbackScope(p.chatId))return;
  const id=String(p.chatId),sender=String(p.sender||'').toLowerCase(),ts=Number(p.timestamp)||0;
  if(sender==='user'){
    if(ts&&!rememberKey(fallbackWatch.seenUsers,id+':'+ts))return;
    const prior=fallbackWatch.turns[id];
    if(prior&&ts&&prior.userTimestamp>=ts)return;
    fallbackWatch.turns[id]={userTimestamp:ts,startedAt:Date.now(),lastAt:Date.now(),candidateAt:0,lastToolEnd:0};
    agentAttentionUntil=0;recordFallback('chat_message','processing',p);traceWatch(name,'user_turn_opened',p);
    fallbackRefresh();
  }else if((sender==='ai'||sender==='assistant')&&Number(p.completedAt)>0){
    const t=fallbackWatch.turns[id];
    if(!t){traceWatch(name,'no_open_turn',p);return;}
    if(t.userTimestamp&&ts&&ts<t.userTimestamp){traceWatch(name,'older_than_user_turn',p);return;}
    const key=id+':'+(ts||Number(p.completedAt));
    if(!rememberKey(fallbackWatch.seenDone,key)){traceWatch(name,'duplicate_completion',p);return;}
    t.candidateAt=Date.now();t.lastAt=t.candidateAt;
    watchInfo.completionCandidates=(watchInfo.completionCandidates||0)+1;
    recordFallback('chat_message','completion_candidate',p);
    traceWatch(name,fallbackActiveCount()?'retained_while_tools_active':'completion_candidate',p);
    fallbackRefresh();
  }
}
function isSelfTool(p){
  const ownName=v=>/^(?:clawd(?:[._:/-]|$)|clawd_pet(?:[._:/-]|$))/i.test(String(v||'').trim());
  if(ownName(p.toolName))return true;
  // Inspect only known routing fields; never log parameters or message bodies.
  if(String(p.toolName||'').toLowerCase()==='package_proxy'){
    const a=p.parameters||{};
    return ['package','packageName','package_name','packageId','package_id','tool','toolName','tool_name','name'].some(k=>ownName(a[k]));
  }
  return false;
}
function matchingTool(p,terminal){
  const name=String(p.toolName||''), id=String(p.chatId||''), inv=String(p.invocationId||p.callId||'');
  const a=fallbackWatch.active;
  if(inv){const i=a.findIndex(t=>t.inv===inv);return i>=0&&(!terminal||!a[i].terminalAt)?i:-1;}
  let candidates=a.map((t,i)=>({t,i})).filter(x=>x.t.tool===name&&(!id||!x.t.chatId||x.t.chatId===id));
  if(!candidates.length)return -1;
  if(terminal){const hit=candidates.find(x=>!x.t.terminalAt);return hit?hit.i:-1;}
  const hit=candidates.find(x=>x.t.terminalAt);
  return hit?hit.i:candidates[0].i;
}
function touchToolTurns(tool,now,ended){
  for(const id of tool.turnIds){
    const t=fallbackWatch.turns[id];if(!t)continue;
    t.lastAt=now;if(ended)t.lastToolEnd=now;
  }
}
function onToolLifecycleHook(event){
  const name=String(event&&(event.eventName||event.event)||'');
  // Observation only: null is the documented no-decision value. Do not run
  // initialization, UI calls or async work in the synchronous interception path.
  try{if(name==='tool_call_intercept')return {action:'allow'};}catch(e){return {action:'allow'};}
  try{
    if(!/^(tool_execution_started|tool_execution_result|tool_execution_error|tool_execution_finished)$/.test(name))return null;
    watchInfo.toolEvents++;
    const p=(event&&(event.eventPayload||event.payload))||{}, tool=String(p.toolName||''), chatId=String(p.chatId||'');
    watchInfo.lastTool={at:Date.now(),event:name,tool,chatId};
    if(!fallbackEnabled()||busy||!tool){traceWatch(name,'disabled_or_self_chat',p);return null;}
    if(isSelfTool(p)){watchInfo.selfTools=(watchInfo.selfTools||0)+1;traceWatch(name,'plugin_self_tool',p);return null;}
    const now=Date.now();
    if(name==='tool_execution_started'){
      if(!fallbackScope(chatId)){watchInfo.unscopedTools++;traceWatch(name,'out_of_scope',p);return null;}
      const ids=openFallbackTurns().filter(id=>!chatId||id===chatId);
      if(!ids.length){watchInfo.noTurnTools=(watchInfo.noTurnTools||0)+1;traceWatch(name,'no_open_turn',p);return null;}
      const inv=String(p.invocationId||p.callId||'');
      if(inv&&fallbackWatch.active.some(t=>t.inv===inv)){traceWatch(name,'duplicate_invocation',p);return null;}
      ids.forEach(id=>{
        const t=fallbackWatch.turns[id];
        // The legacy hook has no reliable ordering/correlation across bridges.
        // A scoped new start can cancel the candidate; an unscoped one may
        // just be a background task, so keep the candidate and wait to drain.
        if(chatId && t.candidateAt){t.candidateAt=0;watchInfo.cancelledCandidates=(watchInfo.cancelledCandidates||0)+1;}
        else if(t.candidateAt)watchInfo.heldCandidates=(watchInfo.heldCandidates||0)+1;
        t.lastAt=now;
      });
      fallbackWatch.active.push({tool,chatId,inv,turnIds:ids,at:now,terminalAt:0});
      if(!chatId)watchInfo.inferredTools=(watchInfo.inferredTools||0)+1;
      recordFallback('tool_lifecycle','executing_tool',p);traceWatch(name,chatId?'scoped':'inferred_from_open_turn',p);
    }else{
      const isFinish=name==='tool_execution_finished';
      if(!isFinish&&(p.invocationId||p.callId)&&fallbackWatch.active.some(t=>t.inv===String(p.invocationId||p.callId)&&t.terminalAt)){traceWatch(name,'duplicate_terminal',p);return null;}
      // A late finished after result-only recovery must not consume a newer
      // same-name invocation. Prefer a matching terminal record when present.
      const i=matchingTool(p,!isFinish);
      const hit=i>=0?fallbackWatch.active[i]:null;
      if(isFinish&&(!hit||!hit.terminalAt)){
        const j=fallbackWatch.reaped.findIndex(t=>t.tool===tool&&(!chatId||!t.chatId||t.chatId===chatId)&&(!(p.invocationId||p.callId)||t.inv===String(p.invocationId||p.callId)));
        if(j>=0){fallbackWatch.reaped.splice(j,1);traceWatch(name,'late_finish_after_reap',p);return null;}
      }
      if(!hit){watchInfo.unmatchedEnds=(watchInfo.unmatchedEnds||0)+1;traceWatch(name,'unmatched_end',p);return null;}
      if(isFinish){fallbackWatch.active.splice(i,1);touchToolTurns(hit,now,true);}
      else {
        hit.terminalAt=now;touchToolTurns(hit,now,true);
        if(name==='tool_execution_error'||p.success===false)watchInfo.lastToolFailure={at:now,tool,chatId};
      }
      recordFallback('tool_lifecycle',isFinish?'tool_finished':'tool_result',p);traceWatch(name,'matched',p);
    }
    fallbackRefresh();
  }catch(e){watchInfo.fallbackError=String(e);}
  return null;
}
function fallbackMaintenance(){
  if(!fallbackEnabled()||busy)return;
  const now=Date.now();
  if(now-fallbackWatch.lastSweep<250)return;
  fallbackWatch.lastSweep=now;
  fallbackWatch.reaped=fallbackWatch.reaped.filter(t=>now-t.reapedAt<60000).slice(-128);
  const old=fallbackWatch.active;
  fallbackWatch.active=old.filter(t=>{
    if(t.terminalAt&&now-t.terminalAt>=2000){
      fallbackWatch.reaped.push({...t,reapedAt:now});
      watchInfo.resultReaped=(watchInfo.resultReaped||0)+1;touchToolTurns(t,now,true);return false;
    }
    if(now-t.at>=600000){
      watchInfo.staleTools=(watchInfo.staleTools||0)+1;
      // Missing all terminal signals: release this uncertain turn quietly.
      t.turnIds.forEach(id=>{if(fallbackWatch.turns[id])delete fallbackWatch.turns[id];});
      fallbackWatch.done=0;return false;
    }
    return true;
  });
  const tracked=new Set(fallbackWatch.active.flatMap(t=>t.turnIds));
  for(const id of openFallbackTurns()){
    const t=fallbackWatch.turns[id];
    if(!tracked.has(id)&&!t.candidateAt&&now-t.lastAt>=300000){
      delete fallbackWatch.turns[id];fallbackWatch.done=0;
      watchInfo.staleTurns=(watchInfo.staleTurns||0)+1;traceWatch('timeout','unknown_turn_reset',{chatId:id});
    }
  }
  if(old.length!==fallbackWatch.active.length)traceWatch('maintenance','tool_records_reaped',{});
  const had=watchInfo.openTurns||watchInfo.activeTools;
  fallbackRefresh();
  if(had&&!fallbackActiveCount()&&!openFallbackTurns().length&&!fallbackWatch.done&&!agentAttentionUntil&&curWork){
    setWork(null);if(pendingLink)flushLink();
  }
}

// 页面重建后把持续状态补发回去
function resyncPet() {
  if (!hostReady) return;
  try { Host.callStatic('syncAgentWork',ctx); } catch(e) { if(curWork) pushWork(curWork); }
  lastBatteryAt = 0;
}
// ==================== 标签联动（moodlet / <clawd>） ====================
// moodlet 的心情 → Clawd 动作
const MOOD_ANIM = {
  sleep: 'sleep', coldwar: 'annoyed', read: 'look', thinking: 'think', speechless: 'dizzy',
  shy: 'shy', busy: 'juggling', typing: 'typing', tsundere: 'annoyed', happy: 'happy',
  eating: 'coffee', slacking: 'bubble', music: 'headphones', coffee: 'coffee', peeking: 'look',
  waiting: 'look', sleepy: 'yawn', cry: 'error', sick: 'low_battery', proud: 'double_jump',
  bored: 'yawn', tipsy: 'dizzy', heartbroken: 'collapse', celebrate: 'double_jump', shocked: 'notify',
  thumbsup: 'happy', surrender: 'collapse', confused: 'dizzy', stop: 'annoyed', sweet: 'love',
  secret: 'shy', dislike: 'annoyed', chill: 'coffee', moody: 'annoyed', lyingflat: 'doze',
  precious: 'love', caught: 'notify', announce: 'notify', qrcode: 'designing', working: 'typing',
  letter: 'carrying', whisper: 'shy', boba: 'coffee', deadline: 'ultrathink'
};
const ANIM_NAMES = ('happy love shy dizzy annoyed error wake notify left right double_jump ' +
  'idle look reading yawn doze bubble sweeping carrying designing coffee headphones low_battery collapse sleep ' +
  'think typing juggling ultrathink building debugger wizard outlaw surf toast jelly talk spin walk wave').split(' ');
// 一些顺手的别名，AI 写错也能认
const ANIM_ALIAS = { jump: 'double_jump', sad: 'error', angry: 'annoyed', thinking: 'think', heart: 'love',
  surprised: 'notify', shocked: 'notify', tired: 'yawn', sleepy: 'yawn', read: 'reading', work: 'typing',
  music: 'headphones', cry: 'error', proud: 'double_jump', celebrate: 'double_jump' };
function normAnim(a) {
  a = String(a || '').trim().toLowerCase().replace(/-/g, '_');
  if (!a) return '';
  if (ANIM_NAMES.indexOf(a) >= 0) return a;
  return ANIM_ALIAS[a] || MOOD_ANIM[a] || '';
}
function attrOf(tag, name) {
  const m = new RegExp('\\b' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i').exec(tag);
  return m ? (m[2] !== undefined ? m[2] : m[3]) : '';
}
// 从一条 AI 消息里找联动标签：<clawd> 优先，其次 moodlet
// 另外按出现顺序生成 seq（组合拳）：[{anim, say, src}]，最多 COMBO_MAX 步
const COMBO_MAX = 3;
function parseLinkTags(raw) {
  const L = (settings && settings.link) || {};
  const out = { anim: '', say: [], source: '', seq: [] };
  let t = String(raw || '').replace(/<think(ing)?>[\s\S]*?<\/think(ing)?>/gi, '');
  t = t.replace(/```[\s\S]*?```/g, '');   // 代码块里的示例不算
  // 工具调用 / 工具结果里的内容不算（比如改代码时写到的 <clawd> 示例）
  t = t.replace(/\x3c(tool(?:_result)?(?:_[A-Za-z0-9]+)?)\b[^>]*>[\s\S]*?\x3c\/\1\s*>/g, '')
       .replace(/<status\b[\s\S]*?<\/status\s*>/gi, '').replace(/`[^`\n]*`/g, '');
  if (L.tag !== false) {
    // 只认独占一行开头的标签
    const re = /^[ \t]*<clawd\b([^>]*?)(\/>|>([\s\S]*?)<\/clawd\s*>)/gim;
    let m;
    while ((m = re.exec(t))) {
      const a = normAnim(attrOf(m[1], 'anim') || attrOf(m[1], 'mood'));
      if (a) { out.anim = a; out.source = 'clawd'; }
      const s = String(m[3] || '').trim();
      if (s && out.say.length < 3) out.say.push(s.slice(0, 200));
    }
  }
  if (!out.anim && L.moodlet !== false) {
    const m = /^[ \t]*<silent\b([^>]*)>/im.exec(t);
    if (m) {
      const a = MOOD_ANIM[String(attrOf(m[1], 'mood')).trim().toLowerCase()];
      if (a) { out.anim = a; out.source = 'moodlet'; }
    }
  }
  // 组合拳：两种标签混在一起，按在正文里出现的位置排序
  const steps = [];
  if (L.tag !== false) {
    const re2 = /^[ \t]*<clawd\b([^>]*?)(\/>|>([\s\S]*?)<\/clawd\s*>)/gim;
    let m2;
    while ((m2 = re2.exec(t))) {
      const a = normAnim(attrOf(m2[1], 'anim') || attrOf(m2[1], 'mood'));
      const s = String(m2[3] || '').trim().slice(0, 200);
      if (a || s) steps.push({ pos: m2.index, anim: a, say: s, src: 'clawd' });
    }
  }
  if (L.moodlet !== false) {
    const re3 = /^[ \t]*<silent\b([^>]*)>/gim;
    let m3;
    while ((m3 = re3.exec(t))) {
      const a = MOOD_ANIM[String(attrOf(m3[1], 'mood')).trim().toLowerCase()];
      if (a) steps.push({ pos: m3.index, anim: a, say: '', src: 'moodlet' });
    }
  }
  steps.sort(function (x, y) { return x.pos - y.pos; });
  // 相邻重复动作（比如 moodlet 和 <clawd> 表达同一个情绪）合并成一步
  for (let i = 0; i < steps.length && out.seq.length < COMBO_MAX; i++) {
    const s = steps[i], prev = out.seq[out.seq.length - 1];
    if (prev && s.anim && prev.anim === s.anim && !s.say) continue;
    if (prev && s.anim && prev.anim === s.anim && !prev.say) { prev.say = s.say; prev.src = s.src; continue; }
    out.seq.push({ anim: s.anim, say: s.say, src: s.src });
  }
  return out;
}
let linkInfo = { events: 0, last: null };
let lastLinkAt = 0, seenMsgKeys = [];
function onChatMessage(event) {
  try {
    const p = (event && (event.eventPayload || event.payload)) || {};
    linkInfo.events++;
    if (!settings) return;
    const sender = String(p.sender || '').toLowerCase();
    if (sender === 'user' && p.chatId && settings.chat.followLatest && !busy) {
      bindingRevision++;
      if (settings.chat.chatId !== p.chatId) setBinding(settings.chat, p.chatId, p.chatTitle);
    }
    if (sender && sender !== 'ai' && sender !== 'assistant') return;
    if (!linkScope(p.chatId)) return;
    if (busy) return;                       // Clawd 自己发的，sendToChat 会处理
    // 桌宠发的消息：回复落库的事件常在 sendToChat 返回后才到，别让它把完整回复换成只念标签
    if (selfReplyAt && Date.now() - selfReplyAt < 30000 && (!p.chatId || p.chatId === selfReplyChat)) return;
    // 养成：在 Operit 里和绑定对话聊也算（按 对话+时间戳 去重，流式更新不重复记）
    const ck = (p.chatId || '') + '|' + (p.timestamp || '');
    if (p.timestamp && countedMsgKeys.indexOf(ck) < 0) {
      countedMsgKeys.push(ck); if (countedMsgKeys.length > 30) countedMsgKeys.shift();
      bump('chat');
    }
    const key = (p.chatId || '') + '|' + (p.timestamp || '') + '|' + String(p.content || '').length;
    if (seenMsgKeys.indexOf(key) >= 0) return;
    seenMsgKeys.push(key); if (seenMsgKeys.length > 30) seenMsgKeys.shift();
    const r = parseLinkTags(p.content);
    const tagSet = {};
    String(p.content || '').replace(/<([a-zA-Z_][\w:-]*)/g, function (_, n) { tagSet[n] = (tagSet[n] || 0) + 1; return _; });
    linkInfo.last = { at: Date.now(), chatId: p.chatId, sender: sender, anim: r.anim, source: r.source, say: r.say.length,
                      tags: Object.keys(tagSet).slice(0, 12).map(function (k) { return k + 'x' + tagSet[k]; }).join(' ') };
    if (!hostReady || (!r.anim && !r.say.length)) return;
    lastLinkAt = Date.now();
    // 消息落库时这一轮往往还没结束（还在 executing/receiving），直接播会被工作动画盖掉。
    // 先存着，等 completed/idle 再播；4 秒兜底。
    pendingLink = r;
    if (pendingLinkTimer) clearTimeout(pendingLinkTimer);
    pendingLinkTimer = setTimeout(flushLink, curWork ? 4000 : 300);
  } catch (e) { lastTickError = 'link: ' + e; }
}
let pendingLink = null, pendingLinkTimer = null;
let selfReplyAt = 0, selfReplyChat = '';
// 桌宠里聊天：念完整回复，把连播的动作挂到对应的那句话上
function comboOverReply(segs, seq) {
  const items = (segs || []).map(function (s) { return { anim: '', text: s }; });
  if (!items.length) return items;
  let cur = 0;
  (seq || []).forEach(function (st) {
    if (!st.anim) return;
    let idx = -1;
    if (st.say) {
      const first = (splitSegments(cleanReply(st.say))[0] || '').trim();
      for (let i = cur; i < items.length && first; i++) {
        const t = items[i].text.trim();
        if (t.indexOf(first) >= 0 || first.indexOf(t) >= 0) { idx = i; break; }
      }
    }
    if (idx < 0) { idx = Math.min(cur, items.length - 1); while (idx < items.length - 1 && items[idx].anim) idx++; }
    if (items[idx].anim) return;            // 没地方挂了，丢掉这一招
    items[idx].anim = st.anim;
    cur = idx + 1;
  });
  if (!items[0].anim && !(seq && seq.length)) items[0].anim = 'happy';
  return items;
}
function flushLink() {
  if (pendingLinkTimer) { clearTimeout(pendingLinkTimer); pendingLinkTimer = null; }
  if (curWork || nativeDshDoneTimer || Date.now()<agentAttentionUntil) return false; // keep active work and completion animation intact
  const r = pendingLink; pendingLink = null;
  if (!r || !hostReady) return false;
  const L = settings.link || {};
  setWork(null);
  lastLinkAt = Date.now();
  if (r.seq && r.seq.length) {
    playCombo(r.seq);
    linkInfo.played = { at: Date.now(), anim: r.seq.map(function (s) { return s.anim || '-'; }).join('>'), say: r.say.length, combo: r.seq.length };
    return true;
  }
  if (r.say.length && L.tagSay !== false) sayText(cleanReply(r.say.join('\n')), { anim: r.anim });
  else if (r.anim) petPlay(r.anim, L.animMs | 0 || 3500);
  linkInfo.played = { at: Date.now(), anim: r.anim, say: r.say.length };
  return true;
}
// 组合拳：每一步先做动作，再冒这一步自己的话；步与步之间至少留够一个动作的时间
function playCombo(seq) {
  const L = settings.link || {};
  const items = [];
  seq.forEach(function (st) {
    const segs = (st.say && L.tagSay !== false) ? splitSegments(cleanReply(st.say)) : [];
    if (!segs.length) { if (st.anim) items.push({ anim: st.anim, text: '' }); return; }
    segs.forEach(function (sg, k) { items.push({ anim: k === 0 ? st.anim : '', text: sg }); });
  });
  if (!items.length) return;
  if (items.length === 1 && !items[0].text) { petPlay(items[0].anim, L.animMs | 0 || 3500); return; }
  speak(items, {});
}
function linkScope(chatId) {
  const W = (settings && settings.watch) || {};
  if (W.scope === 'all') return true;
  const bound = settings.chat && settings.chat.chatId;
  return !!bound && chatId === bound;
}
// ==================== 输入菜单开关：标签提示词 ====================
const PROMPT_ENV = 'CLAWD_TAG_PROMPT';
const PROMPT_TOGGLE_ID = 'clawd_tag_prompt';
// 读开关：优先已加载的 settings.json，没加载时读环境变量镜像（提示词钩子可能跑在未初始化的上下文里）
function promptEnabled() {
  if (settings && settings.link) return settings.link.tag !== false && settings.link.tagPrompt !== false;
  try {
    if (typeof getEnv === 'function') {
      const v = String(getEnv(PROMPT_ENV) || '').trim().toLowerCase();
      if (v) return v === 'true' || v === '1';
    }
  } catch (e) { }
  return DEFAULTS.link.tagPrompt !== false;
}
async function setPromptEnabled(on) {
  if (!settings) { try { await loadSettings(); } catch (e) { } }
  if (settings) {
    settings.link = settings.link || {};
    settings.link.tagPrompt = !!on;
    await saveSettings();
  }
  try { await Tools.SoftwareSettings.writeEnvironmentVariable(PROMPT_ENV, on ? 'true' : 'false'); } catch (e) { }
  // 重新打开时清掉「已挂过」记录，下一条消息重新挂一次说明
  if (on) { try { await Tools.SoftwareSettings.writeEnvironmentVariable(GUIDED_ENV, '{}'); } catch (e) { } }
}
async function onInputMenuToggle(event) {
  const p = (event && event.eventPayload) || {};
  if (!settings) { try { await loadSettings(); } catch (e) { } }
  const on = promptEnabled();
  if (p.action === 'create') {
    return {
      toggles: [{
        id: PROMPT_TOGGLE_ID,
        title: petEmoji() + ' ' + (petName() || 'Clawd') + ' 标签',
        description: '开：告诉 AI 可以用 <clawd> 标签让桌宠做动作、说话；关：不注入（标签照样能识别）',
        isChecked: on,
        slot: 'general'
      }]
    };
  }
  if (p.action === 'toggle' && p.toggleId === PROMPT_TOGGLE_ID) {
    await setPromptEnabled(!on);
    return null;
  }
  return null;
}
// 标签用法说明正文（两种注入方式共用）
const GUIDE_ID = 'clawd_tag_guide';
function tagGuideText() {
  const who = petName() || petSpeech().self || '一只桌宠';
  return '【Clawd 桌宠】用户桌面上有一只叫 ' + who + ' 的桌宠。想让它做动作或替你在桌面说句话时，在回复里写（独占一行）：\n' +
    '<clawd anim="动作">一句简短的话（可留空）</clawd>\n' +
    '动作：happy love shy dizzy annoyed error notify double_jump look reading yawn doze bubble coffee headphones collapse sleep think typing juggling ultrathink building wizard surf toast jelly。' +
    '一条回复最多 3 个，会按出现顺序连播（每句话跟着自己的动作出来）；只在情绪或场景合适时用，不要每句都加。';
}
function promptMode() {
  const m = settings && settings.link && settings.link.promptMode;
  if (m) return m;
  try { if (typeof getEnv === 'function') { const v = String(getEnv('CLAWD_TAG_PROMPT_MODE') || '').trim(); if (v) return v; } } catch (e) { }
  return 'attach';
}
// 已挂过说明的对话：存在环境变量里（钩子可能跑在没加载 settings 的上下文，环境变量两边都读得到）
const GUIDED_ENV = 'CLAWD_TAG_GUIDED';
function guidedChats() {
  try {
    if (typeof getEnv === 'function') { const o = JSON.parse(String(getEnv(GUIDED_ENV) || '{}')); if (o && typeof o === 'object') return o; }
  } catch (e) { }
  return {};
}
function saveGuidedChats(o) {
  try { Tools.SoftwareSettings.writeEnvironmentVariable(GUIDED_ENV, JSON.stringify(o)); } catch (e) { }
}
// 落盘注入：作为附件挂在用户消息后面，随消息存进聊天记录。
// 历史里已经有这份说明就不重复挂（被上下文总结截掉后会自动补回来）。
function onPromptInput(event) {
  try {
    const p = (event && event.eventPayload) || {};
    const stage = String(p.stage || event.eventName || '');
    if (stage !== 'before_process') return null;
    if (!promptEnabled() || promptMode() !== 'attach') return null;
    if (settings && !linkScope(p.chatId)) return null;
    const input = String(p.processedInput || p.rawInput || '');
    if (!input.trim() || input.indexOf(GUIDE_ID) >= 0) return null;
    const hist = p.chatHistory || p.preparedHistory || [];
    // 调试：记下 payload 里有什么，便于确认历史是否可用
    linkInfo.guideProbe = { keys: Object.keys(p).join(','), hist: hist.length,
      hasGuide: hist.some(function (t) { return String((t && t.content) || '').indexOf(GUIDE_ID) >= 0; }) };
    try { Tools.SoftwareSettings.writeEnvironmentVariable('CLAWD_GUIDE_PROBE', JSON.stringify(linkInfo.guideProbe)); } catch (e) { }
    for (let i = 0; i < hist.length; i++) {
      if (String((hist[i] && hist[i].content) || '').indexOf(GUIDE_ID) >= 0) return null;
    }
    // 历史里拿不到（钩子阶段可能不带历史）：按对话记一笔，挂过就不再挂
    const cid = String(p.chatId || '');
    const done = guidedChats();
    if (cid && done[cid]) return null;
    if (cid) { done[cid] = Date.now(); saveGuidedChats(done); }
    const c = tagGuideText();
    const esc = c.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    linkInfo.guideAt = Date.now();
    return input + '\n\n<attachment id="' + GUIDE_ID + '" filename="' + petEmoji() + ' ' + (petName() || 'Clawd') + ' 标签说明" type="text/plain" size="' + c.length + '">' + esc + '</attachment>';
  } catch (e) { return null; }
}
// 告诉 AI 可以用 <clawd> 标签（不落盘：每次请求临时拼进系统提示词）
function onSystemPrompt(event) {
  try {
    const name = String((event && event.eventName) || '');
    if (name && name !== 'after_compose_system_prompt') return;
    if (!promptEnabled() || promptMode() !== 'system') return;
    const p = (event && event.eventPayload) || {};
    if (settings && !linkScope(p.chatId)) return;
    const original = String(p.systemPrompt || '');
    if (original.indexOf('<clawd') >= 0) return;
    return original + '\n\n' + tagGuideText();
  } catch (e) { return; }
}
// 主对话里把 <clawd> 渲染成小卡片
function onXmlRender(event) {
  const p = (event && event.eventPayload) || {};
  if (String(p.tagName || '').toLowerCase() !== 'clawd') return { handled: false };
  const xml = String(p.xmlContent || '');
  const head = (/<clawd\b([^>]*)>/i.exec(xml) || [])[1] || '';
  const animRaw = attrOf(head, 'anim') || attrOf(head, 'mood');
  const anim = normAnim(animRaw) || '';
  const text = xml.replace(/^<clawd\b[^>]*>/i, '').replace(/<\/clawd\s*>$/i, '').trim();
  let h = 0; for (let i = 0; i < xml.length; i++) h = (h * 31 + xml.charCodeAt(i)) | 0;
  const fp = (h >>> 0).toString(36);
  try {
    const ui = require('./ui/clawd_tag.ui.js');
    return {
      handled: true,
      composeDsl: {
        screen: ui.default || ui,
        state: { _anim: anim, _animRaw: animRaw, _text: text, _name: petName(), _emoji: petEmoji() },
        memo: { fingerprint: fp },
        moduleSpec: { id: 'clawd_tag_' + fp, runtime: 'compose_dsl' }
      }
    };
  } catch (e) {
    return { handled: true, text: petEmoji() + ' ' + (anim ? '[' + anim + '] ' : '') + text };
  }
}

// 兜底：长时间没有状态事件就别一直干活
function watchdog() {
  // 缺少结束事件时复位；兼容模式的工具/消息事件更稀疏，给长任务更长时间。
  if (watchInfo.nativeEvents===0) { fallbackMaintenance(); return; }
  const timeout = 20000;
  if (curWork && !busy && Date.now() - lastRuntimeAt > timeout) {
    watchInfo.watchdogAt = Date.now();
    resetFallbackWatch();
    setWork(null);
    if (pendingLink) flushLink();
  }
}
// 电量
let batteryInfo = null, lastBatteryAt = 0;
async function checkBattery() {
  if (!hostReady || !(settings.idle && settings.idle.lowBattery !== false)) return;
  if (Date.now() - lastBatteryAt < 120000) return;
  lastBatteryAt = Date.now();
  try {
    const d = await Tools.System.getDeviceInfo();
    const lv = +(d && d.batteryLevel), ch = !!(d && d.batteryCharging);
    batteryInfo = { level: lv, charging: ch };
    evalPet('window.clawdSet&&window.clawdSet(' + JSON.stringify({ lowBattery: lv > 0 && lv <= 20 && !ch }) + ')');
  } catch (e) { batteryInfo = { error: String(e) }; }
}

// ==================== 页面拼装 ====================
async function buildPetHtml() {
  const tpl = await readText(await ToolPkg.readResource('pet_html', 'pet.html', true));
  const imgs = {};
  const spr = await buildSpr();
  const I = settings.idle || {};
  const cfg = { canvasWidth:skinCanvas.width, canvasHeight:skinCanvas.height, smooth:!!skinCanvas.smooth, renderScale:skinCanvas.renderScale||1, importedPack:!!activePackMeta, packMotion:packMotion(), sleepAfterMs: Math.max(1, settings.pet.sleepAfterMin) * 60000,
                idleVariety: I.variety !== false, idleGapSec: +I.gapSec || 60, musicIdle: !!I.music, leanDeg: settings.pet.leanDeg == null ? 12 : +settings.pet.leanDeg, leanShift: settings.pet.leanShift == null ? 6 : +settings.pet.leanShift,
                locked: lockedAnims() };
  const sm = String(settings.pet.startMode || 'mini:right');
  const init = sm.indexOf('mini:') === 0
    ? "clawdInit('mini'," + JSON.stringify(sm.slice(5)) + ");"
    : "clawdInit('free');";
  return tpl.replace('/*__IMGS__*/{}', JSON.stringify(imgs))
            .replace('/*__SPR__*/{}', JSON.stringify(spr))
            .replace('/*__WHALE_ATLAS__*/""', JSON.stringify(sprSrc==='builtin-whale'?BUILTIN_WHALE_ATLAS:{}))
            .replace('/*__CFG__*/{ sleepAfterMs: 300000 }', JSON.stringify(cfg))
            .replace('/*__INIT__*/', init);
}
async function buildBubbleHtml() {
  return await readText(await ToolPkg.readResource('bubble_html', 'bubble.html', true));
}

function pushCanvas() {
  const c = skinCanvas;
  Host.callStatic('setCanvas', ctx, c.width, c.height,
    c.hitFree[0],c.hitFree[1],c.hitFree[2],c.hitFree[3],
    c.hitEdge[0],c.hitEdge[1],c.hitEdge[2],c.hitEdge[3]);
}
function pushConfig() {
  const p = settings.pet, b = settings.bubble;
  try {
    const neo = skinNeo();   // 像素贴边素材自己已经「藏」了半截身子，画布不用再往外推
    pushCanvas();
    Host.callStatic('configure', ctx, p.sizeDp | 0, neo ? skinCanvas.miniHide : +p.miniHide, +p.miniTrigger,
      p.longPressMs | 0, p.doubleTapMs | 0, b.widthDp | 0, b.maxHeightDp | 0);
    Host.callStatic('setBubbleAnchor', ctx, neo ? skinCanvas.anchorTop : +b.anchorTop, neo ? skinCanvas.anchorBottom : +b.anchorBottom);
  } catch (e) { hostError = 'configure: ' + e; }
  try { Host.callStatic('setHitScale', ctx, +p.hitScale || 1); } catch (e) { }
}

async function showPet() {
  if (!(await ensureHost())) return { ok: false, error: hostError };
  const st0 = nativeState();
  if (st0 && st0.canOverlay === false) return { ok: false, error: 'no_overlay_permission' };
  const petHtml = await buildPetHtml();
  const bubbleHtml = await buildBubbleHtml();
  const p = settings.pet;
  try {
    pushCanvas();
    Host.callStatic('show', ctx, petHtml, bubbleHtml, 'file://' + CFG_DIR + '/',
      p.sizeDp | 0, p.x | 0, p.y | 0, String(p.startMode || ''));
  } catch (e) { return { ok: false, error: 'show: ' + e }; }
  await sleep(300);
  pushConfig();
  resyncPet();
  return { ok: true, state: nativeState() };
}
function hidePet() {
  stopSpeech();
  try { Host.callStatic('hide', ctx); } catch (e) { }
}

// ==================== 文本清洗 & 分段 ====================
function cleanReply(text) {
  let t = String(text || '');
  const f = settings.filter;
  // 思考过程永远不要
  t = t.replace(/<think(ing)?>[\s\S]*?<\/think(ing)?>/gi, '');
  // <clawd>话</clawd> 保留里面的话（就是说给桌面听的）
  t = t.replace(/<clawd\b[^>]*>([\s\S]*?)<\/clawd\s*>/gi, '\n$1\n').replace(/<clawd\b[^>]*\/>/gi, '');
  if (f.stripCodeBlocks) t = t.replace(/```[\s\S]*?```/g, '（代码已省略）');
  if (f.stripTags) {
    // 成对标签整个去掉（工具调用、卡片、moodlet 等）
    for (let i = 0; i < 4; i++) {
      t = t.replace(/<([a-zA-Z][\w:-]*)\b[^>]*>[\s\S]*?<\/\1\s*>/g, '');
    }
    t = t.replace(/<\/?[a-zA-Z][\w:-]*\b[^>]*\/?>/g, '');   // 残留单标签
  }
  if (f.stripMarkdown) {
    t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, '')            // 图片
         .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')          // 链接
         .replace(/`([^`]+)`/g, '$1')
         .replace(/^\s{0,3}#{1,6}\s+/gm, '')
         .replace(/^\s{0,3}>\s?/gm, '')
         .replace(/^\s*[-*+]\s+/gm, '· ')
         .replace(/(\*\*|__)(.+?)\1/g, '$2')
         .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2')
         .replace(/^\s*([-*_]\s*){3,}$/gm, '')
         .replace(/^\|.*\|$/gm, '');                       // 表格行
  }
  return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// waifu 风格分段：先按空行/换行，再按句末标点；短句合并，长句再切
function splitSegments(text) {
  const maxC = settings.bubble.maxSegmentChars | 0 || 90;
  const out = [];
  const paras = String(text).split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
  for (const para of paras) {
    const sentences = para.match(/[^。！？!?…~～]+[。！？!?…~～]*[」』”"）)]*|[^。！？!?…~～]+$/g) || [para];
    let buf = '';
    for (let s of sentences) {
      s = s.trim(); if (!s) continue;
      if ((buf + s).length <= maxC) { buf += s; continue; }
      if (buf) out.push(buf);
      while (s.length > maxC) {
        // 尽量在逗号处切
        let cut = Math.max(s.lastIndexOf('，', maxC), s.lastIndexOf(',', maxC), s.lastIndexOf('、', maxC));
        if (cut < maxC * 0.4) cut = maxC;
        out.push(s.slice(0, cut + 1).trim());
        s = s.slice(cut + 1).trim();
      }
      buf = s;
    }
    if (buf) out.push(buf);
  }
  // 只合并「极碎」的段（列表项、几个字的感叹），保持一条一条的聊天感
  const merged = [];
  for (const seg of out) {
    const prev = merged[merged.length - 1];
    const tiny = function (s) { return s.length <= 6 || /^·/.test(s); };
    // 列表头（以冒号结尾）后面跟着的列表项、以及相邻的列表项，都并进同一条
    const prevOpen = /[：:]$/.test(prev || '') || /(^|\n)·/.test(prev || '');
    if (prev !== undefined && tiny(seg) && (tiny(prev) || prevOpen) && prev.length + seg.length + 1 <= maxC) {
      merged[merged.length - 1] = prev + '\n' + seg;
    } else {
      merged.push(seg);
    }
  }
  return merged;
}

// ==================== 说话（分段队列） ====================
function stopSpeech() {
  if (speech.timer) clearTimeout(speech.timer);
  speech = { queue: [], shown: [], timer: null, current: null, done: false };
}
// （旧的翻页时长函数已移除，见下方 typeDelay / lingerMs）
// 一条一条冒出来（像聊天消息）：
//   · 下一条的出现间隔 = 模拟「打字」时间（按上一条长度算），比阅读时长短
//   · 最多同时显示 bubble.maxVisible 条，旧的变淡、最旧的飘走
//   · 全部冒完后整组停留 linger，再一起收起
//   · 戳 / 点气泡 = 立刻冒下一条；已经冒完时 = 立刻收起
function typeDelay(seg) {
  const b = settings.bubble;
  const ms = (b.gapMs | 0) + seg.length * (b.typeCharMs | 0);
  return Math.max(500, Math.min(ms, b.maxGapMs | 0 || 4000));
}
function lingerMs() {
  // 收起前的停留：按最后几条的总字数估阅读时间
  const b = settings.bubble;
  const shown = speech.shown.slice(-(b.maxVisible | 0 || 3));
  const chars = shown.reduce(function (n, s) { return n + s.length; }, 0);
  return Math.min(b.segmentMs + chars * b.perCharMs, b.maxSegmentMs) + b.lingerMs;
}
// segments: string[]；opts: {anim}
function speak(segments, opts) {
  opts = opts || {};
  stopSpeech();
  if (!segments || !segments.length) return;
  speech.queue = segments.slice();
  speech.shown = [];
  speech.opts = opts;
  if (opts.anim) petPlay(opts.anim, 2600);
  else if (!curWork && !opts.quiet) {
    const first = typeof segments[0] === 'string' ? segments[0] : String((segments[0] && segments[0].text) || '');
    const mood = segments.length <= 2 ? lineMood(first) : '';
    if (mood) petPlay(mood, 2600);
    else if (skinNeo()) petPlay('talk', Math.min(6000, 1800 + segments.length * 1200));
  }
  bubbleCall('reset', {});
  nextSegment();
}
function nextSegment() {
  if (speech.timer) { clearTimeout(speech.timer); speech.timer = null; }
  if (!speech.queue.length) {
    // 冒完了：再被催一下就直接收起
    closeSpeech();
    return;
  }
  // 队列项可以是字符串，也可以是组合拳的 {anim, text}
  const item = speech.queue.shift();
  const seg = typeof item === 'string' ? item : String((item && item.text) || '');
  const hold = (settings.link && settings.link.animMs) | 0 || 3500;
  if (item && typeof item === 'object' && item.anim) { petPlay(item.anim, hold); speech.stepAt = Date.now(); }
  if (seg) {
    speech.shown.push(seg);
    speech.current = seg;
    bubbleCall('push', { text: seg, max: settings.bubble.maxVisible | 0 || 2, maxH: ((settings.bubble.maxHeightDp | 0) || 320) - 6 });
    try { Host.callStatic('showBubble', ctx); } catch (e) { }
  }
  if (speech.queue.length) {
    const nx = speech.queue[0];
    const nxText = typeof nx === 'string' ? nx : String((nx && nx.text) || '');
    let d = typeDelay(seg || nxText || 'x');   // 按刚冒出来这条的字数留阅读时间
    // 下一项是新的一招：等当前动作差不多播完再换
    if (nx && typeof nx === 'object' && nx.anim) d = Math.max(d, Math.max(0, hold - 400 - (Date.now() - (speech.stepAt || 0))));
    speech.timer = setTimeout(nextSegment, d);
  } else {
    speech.done = true;
    speech.timer = setTimeout(closeSpeech, lingerMs());
  }
}
function closeSpeech() {
  if (speech.timer) { clearTimeout(speech.timer); speech.timer = null; }
  try { Host.callStatic('hideBubble', ctx); } catch (e) { }
  speech.current = null;
  speech.done = false;
}
// 短句看情绪配动作：没写 anim 的气泡用它；认不出来返回 ''
const LINE_MOODS = [
  ['dizzy',   /晕|转圈圈|眼冒金星|@_@/],
  ['annoyed', /哼|干嘛|生气|气死|烦|别戳|报警|讨厌|不理你|凶|💢|😠|😤/],
  ['error',   /呜|哭|难过|伤心|委屈|疼|痛|555|😢|😭|心碎/],
  ['shy',     /喜欢|爱你|贴贴|在呢|嘿嘿|害羞|摸摸|抱抱|❤|♥|💕|🥰|😳|♡/],
  ['notify',  /吓|啊！|诶！|哇！|！！|😱|天哪/],
  ['happy',   /开心|哈哈|好耶|耶|太好了|嘻嘻|😆|😄|🎉/]
];
function lineMood(text) {
  const s = String(text || '');
  if (!s || s.length > 30) return '';
  for (let i = 0; i < LINE_MOODS.length; i++) if (LINE_MOODS[i][1].test(s)) return LINE_MOODS[i][0];
  return '';
}
function sayText(text, opts) {
  speak(splitSegments(String(text || '')), opts);
}

// ==================== 对话 ====================
function setBinding(chat, id, title) {
  chat.chatId = id || '';
  chat.boundTitle = title || '';
}

// 自动模式每次发送前重新查询，不把过期的缓存当作发送目标。
let bindingRevision = 0;
async function followLatestChat() {
  const chat = settings.chat;
  if (!chat.followLatest) return '';
  const revision = ++bindingRevision;
  const list = () => Tools.Chat.listChats({limit: 1, sort_by: 'updatedAt', sort_order: 'desc'});
  let result;
  try {
    result = await list();
  } catch (e) {
    if (!SERVICE_ERR_RE.test(String(e)) || !(await startChatService())) return null;
    try { result = await list(); } catch (retryError) { return null; }
  }
  if (revision !== bindingRevision || chat !== settings.chat || !chat.followLatest) return null;
  if (!result || result.success === false || !Array.isArray(result.chats)) return null;
  const latest = result.chats[0];
  setBinding(chat, latest && latest.id, latest && latest.title);
  return chat.chatId;
}

async function ensureChatId() {
  const c = settings.chat;
  if (c.followLatest) return followLatestChat();
  const id = c.chatId;
  if (!id) return '';
  // 固定绑定失效时不能改发到其他对话。
  let match;
  try {
    const r = await Tools.Chat.findChat({query:id, match:'exact'});
    if (r && r.chat && r.chat.id === id) match = r.chat;
  } catch (e) { }
  if (!match) {
    try {
      const all = await Tools.Chat.listAll();
      if (!all || !Array.isArray(all.chats) || all.success === false) return null;
      match = all.chats.find(x => x.id === id);
    } catch (e) { return null; }
  }
  if (c !== settings.chat || c.followLatest || c.chatId !== id) return '';
  setBinding(c, match && match.id, match && match.title);
  return c.chatId;
}

function promptBinding(unavailable) {
  busy = false;
  setWork(null);
  chatFail = '';
  sayText(unavailable ? '暂时找不到可用对话，请打开 Operit 重试，或在 Clawd 设置里绑定对话。' : '先帮我绑定一个对话吧！打开 Clawd 设置 → 绑定对话，选择或新建一个对话。', {anim:'confused'});
  return {ok:false, needsBinding:true};
}

// Operit 的发送消息走 send_message_to_ai，它依赖 FloatingChatService；服务未启动时
// 引擎抛 "Service not connected"（桌宠从覆盖层发消息、Operit 在后台时很常见）。
// api_version >= 1.0.1 可用 Tools.Chat.call，先拉起服务再重试一次；没有这个能力就只报人话。
const SERVICE_ERR_RE = /service\s*not\s*connected/i;
let chatServiceState = 'not tried';
async function startChatService() {
  try {
    if (!Tools.Chat || typeof Tools.Chat.call !== 'function') {
      chatServiceState = 'unsupported: no Tools.Chat.call';
      return false;
    }
    await Tools.Chat.call('start_chat_service', { timeout_ms: 30000 });
    chatServiceState = 'started';
    return true;
  } catch (e) {
    chatServiceState = 'start failed: ' + String((e && e.message) || e).slice(0, 120);
    return false;
  }
}
function sendOptions(c) {
  return { persist_turn: true, notify_reply: !!c.notifyReply, hide_user_message: !!c.hideUserMessage,
           disable_warning: true, timeout_ms: c.timeoutMs | 0 };
}
async function sendToChat(text) {
  if (busy) { sayText('等我说完这句…'); return { ok: false, error: 'busy' }; }
  busy = true;
  stopSpeech();
  bubbleCall('typing', { hint: '' });
  try { Host.callStatic('showBubble', ctx); } catch (e) { }
  setWork('think');
  try {
    const chatId = await ensureChatId();
    if (!chatId) return promptBinding(chatId === null);
    const c = settings.chat;
    let res;
    try {
      res = await Tools.Chat.sendMessage(text, chatId, c.roleCardId || undefined, c.senderName || undefined, sendOptions(c));
    } catch (e) {
      // 服务没连上：拉起服务后重试一次（其他错误直接往外抛）
      if (!SERVICE_ERR_RE.test(String((e && e.message) || e)) || !(await startChatService())) throw e;
      res = await Tools.Chat.sendMessage(text, chatId, c.roleCardId || undefined, c.senderName || undefined, sendOptions(c));
    }
    if (res && (res.success === false || res.ok === false)) throw new Error(res.error || res.message || '发送失败');
    chatServiceState = 'connected';
    const raw = (res && res.aiResponse) || '';
    const clean = cleanReply(raw);
    const segs = splitSegments(clean || '（Clawd 收到了，但回复里没有可以说的文字）');
    lastReply = { text: clean, segments: segs, at: Date.now() };
    busy = false;
    setWork(null);
    selfReplyAt = Date.now(); selfReplyChat = chatId;
    bump('chat');
    if (pendingLinkTimer) { clearTimeout(pendingLinkTimer); pendingLinkTimer = null; }
    pendingLink = null;
    const tagged = parseLinkTags(raw);
    speak(comboOverReply(segs, tagged.seq), {});
    return { ok: true, chatId: chatId, segments: segs.length };
  } catch (e) {
    busy = false;
    setWork(null);
    chatFail = String((e && e.message) || e).slice(0, 200);
    if (/chat (?:not found|does not exist)|(?:对话|聊天)不存在|找不到(?:对话|聊天)/i.test(chatFail)) return promptBinding();
    petPlay('error', 3000);
    sayText(SERVICE_ERR_RE.test(chatFail) ? '连不上 Operit 的聊天服务，把 Operit 切到前台再试一次' : ('呜，没发出去：' + chatFail.slice(0, 60)));
    return { ok: false, error: chatFail };
  }
}

// ==================== 养成 ====================
const LEVELS = [0, 30, 80, 160, 300, 500, 800, 1200];
const LEVEL_NAMES = ['陌生蟹', '点头之交', '熟蟹', '好朋友', '老朋友', '挚友', '灵魂伙伴', '命中注定'];
// 动作图鉴：need 为空 = 一开始就有
const UNLOCKS = [
  { anim: 'look', name: '东张西望', need: null },
  { anim: 'reading', name: '看书', need: null },
  { anim: 'yawn', name: '打哈欠', need: null },
  { anim: 'bubble', name: '吹泡泡', need: { chats: 10 } },
  { anim: 'coffee', name: '喝咖啡', need: { days: 2 }, how: '早上发呆' },
  { anim: 'sweeping', name: '扫地', need: { pokes: 30 } },
  { anim: 'carrying', name: '搬箱子', need: { chats: 30 } },
  { anim: 'designing', name: '画画', need: { days: 5 } },
  { anim: 'love', name: '爱心眼', need: { level: 2 }, how: '长按' },
  { anim: 'headphones', name: '听歌', need: { level: 3 } },
  { anim: 'outlaw', name: '牛仔', need: { nights: 3 }, how: '深夜发呆' },
  { anim: 'wizard', name: '魔法', need: { level: 5 } }
];
// 像素皮肤：图鉴显示的名字跟着素材走（解锁条件不变）
const UNLOCK_NEO = {
  bubble: { name: '打盹冒泡' }, coffee: { name: '充电' }, sweeping: { name: '散步' },
  carrying: { name: '挥手' }, love: { name: '害羞' }, outlaw: { name: '转圈圈' }, wizard: { name: '变水母' }
};
function unlockName(u) { return (skinNeo() && UNLOCK_NEO[u.anim] && UNLOCK_NEO[u.anim].name) || u.name; }
let stats = null, pendingCheer = [], countedMsgKeys = [];
function today() {
  const d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function newDay() { return { date: today(), chats: 0, pokes: 0, longPress: 0, pokeXp: 0, lpXp: 0 }; }
function normStats(s) {
  const o = Object.assign({ since: Date.now(), xp: 0, chats: 0, pokes: 0, longPress: 0, nights: 0,
    activeDays: 0, lastDay: '', nightDay: '', unlocked: [] }, s || {});
  if (!o.day) o.day = newDay();
  if (!Array.isArray(o.unlocked)) o.unlocked = [];
  return o;
}
async function readStatsFile() {
  const r=await readState('stats.json');
  statsState=r.state;
  return r.value||null;
}
async function saveStats() {
  if(stateBlocked(statsState)){statsSaved='blocked ('+statsState+')';return false;}
  const ok=await writeState('stats.json',stats);
  statsSaved=ok?'ok':'fail: '+(writeFails['private/stats.json']||'unknown');
  if(ok)statsState='loaded';
  return ok;
}
async function loadStats() {
  const s = await readStatsFile();
  stats = normStats(s);
  if (!s || !stats.unlocked.length) { stats.unlocked = computeUnlocked(); touchDay(); await saveStats(); }
  return stats;
}
// 钩子可能跑在另一个 JS 环境里，各有一份内存。所以每次都以文件为准：读 → 改 → 立刻写，串行执行
let statsChain = Promise.resolve(), lastStatsSync = 0;
function adoptStats(d) {          // 换成文件里的最新数据；别处带来的升级/解锁在这里补播
  const beforeLv = levelOf(stats.xp), old = stats.unlocked.slice();
  stats = normStats(d);
  const lv = levelOf(stats.xp);
  if (lv > beforeLv) pendingCheer.push('亲密度升级！Lv' + (lv + 1) + ' ' + LEVEL_NAMES[lv]);
  const fresh = stats.unlocked.filter(function (a) { return old.indexOf(a) < 0; });
  fresh.forEach(function (a) {
    const u = UNLOCKS.filter(function (x) { return x.anim === a; })[0];
    if (u) pendingCheer.push('解锁新动作：' + unlockName(u) + (u.how ? '（' + u.how + '）' : ''));
  });
  if (fresh.length && hostReady) evalPet('window.clawdSetLocked&&window.clawdSetLocked(' + JSON.stringify(lockedAnims()) + ')');
}
function syncStats() {
  if (!stats) return statsChain;
  statsChain = statsChain.then(async function () {
    const d = await readStatsFile();
    if (d) adoptStats(d);
    lastStatsSync = Date.now();
  }).catch(function (e) { lastTickError = 'stats sync: ' + e; });
  return statsChain;
}
function levelOf(xp) { let i = 0; while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1]) i++; return i; }
function daysKnown() { return Math.floor((Date.now() - stats.since) / 86400000) + 1; }
function needGap(n) {   // 还差多少：返回文字，满足返回 ''
  if (!n) return '';
  if (n.chats && stats.chats < n.chats) return '再聊 ' + (n.chats - stats.chats) + ' 次';
  if (n.pokes && stats.pokes < n.pokes) return '再戳 ' + (n.pokes - stats.pokes) + ' 下';
  if (n.days && daysKnown() < n.days) return '认识第 ' + n.days + ' 天';
  if (n.level && levelOf(stats.xp) + 1 < n.level) return '亲密度 Lv' + n.level;
  if (n.nights && stats.nights < n.nights) return '再熬夜 ' + (n.nights - stats.nights) + ' 次';
  return '';
}
function computeUnlocked() { return UNLOCKS.filter(function (u) { return !needGap(u.need); }).map(function (u) { return u.anim; }); }
function lockedAnims() {
  if (!stats) return [];
  return UNLOCKS.map(function (u) { return u.anim; }).filter(function (a) { return stats.unlocked.indexOf(a) < 0; });
}
function touchDay() {
  const t = today();
  if (!stats.day || stats.day.date !== t) stats.day = newDay();
  if (stats.lastDay !== t) { stats.lastDay = t; stats.activeDays++; stats.xp += 10; }
}
function bump(kind, n) {
  statsChain = statsChain.then(async function () {
    const d = await readStatsFile();
    if (!stats) { await loadStats(); }         // 钩子环境里可能还没加载过
    else if (d) adoptStats(d);
    applyBump(kind, n);
    await saveStats();
    lastStatsSync = Date.now();
  }).catch(function (e) { lastTickError = 'stats: ' + e; });
  return statsChain;
}
function applyBump(kind, n) {
  n = n || 1;
  const before = levelOf(stats.xp);
  touchDay();
  if (kind === 'chat') {
    stats.chats += n; stats.day.chats += n; stats.xp += 3 * n;
    const h = new Date().getHours();
    if (h < 5 && stats.nightDay !== today()) { stats.nightDay = today(); stats.nights++; }
  } else if (kind === 'poke') {
    stats.pokes += n; stats.day.pokes += n;
    const g = Math.min(n, 20 - stats.day.pokeXp);      // 戳每天最多加 20
    if (g > 0) { stats.day.pokeXp += g; stats.xp += g; }
  } else if (kind === 'longPress') {
    stats.longPress++; stats.day.longPress++;
    if (stats.day.lpXp < 10) { stats.day.lpXp += 2; stats.xp += 2; }   // 摸摸每天最多加 10
  }
  checkUnlocks(before);
}
function checkUnlocks(beforeLv) {
  const now = computeUnlocked();
  const fresh = now.filter(function (a) { return stats.unlocked.indexOf(a) < 0; });
  fresh.forEach(function (a) { stats.unlocked.push(a); });
  const lv = levelOf(stats.xp);
  if (lv > beforeLv) pendingCheer.push('亲密度升级！Lv' + (lv + 1) + ' ' + LEVEL_NAMES[lv]);
  fresh.forEach(function (a) {
    const u = UNLOCKS.filter(function (x) { return x.anim === a; })[0];
    pendingCheer.push('解锁新动作：' + unlockName(u) + (u.how ? '（' + u.how + '）' : ''));
  });
  if (fresh.length && hostReady) evalPet('window.clawdSetLocked&&window.clawdSetLocked(' + JSON.stringify(lockedAnims()) + ')');
}
function levelInfo() {
  const lv = levelOf(stats.xp), lo = LEVELS[lv], hi = LEVELS[lv + 1];
  return { lv: lv + 1, name: LEVEL_NAMES[lv], xp: stats.xp, lo: lo, hi: hi || null,
           pct: hi ? Math.round((stats.xp - lo) * 100 / (hi - lo)) : 100 };
}
function nextUnlock() {
  for (const u of UNLOCKS) { if (stats.unlocked.indexOf(u.anim) < 0) return { name: unlockName(u), gap: needGap(u.need) }; }
  return null;
}
// 桌面长按：气泡里弹一张像素小卡
function showStatusCard() {
  if (!stats || busy) return;
  const L = levelInfo(), nx = nextUnlock(), cells = 10, on = Math.round(L.pct / 100 * cells);
  let bar = '';
  for (let i = 0; i < cells; i++) bar += '<b' + (i < on ? ' class="on"' : '') + '></b>';
  const html = '<div class="px">' +
    '<div class="px-h">♥ Lv' + L.lv + ' ' + L.name + '</div>' +
    '<div class="px-bar">' + bar + '</div>' +
    '<div class="px-s">' + (L.hi ? 'XP ' + L.xp + ' / ' + L.hi : 'XP ' + L.xp + ' · 满级') + ' · 认识第 ' + daysKnown() + ' 天</div>' +
    '<div class="px-s">今天 聊' + stats.day.chats + ' · 戳' + stats.day.pokes + ' · 摸' + stats.day.longPress + '</div>' +
    (nx ? '<div class="px-s px-n">下个解锁：' + nx.name + '（' + nx.gap + '）</div>' : '<div class="px-s px-n">图鉴全开啦</div>') +
    '</div>';
  stopSpeech();
  bubbleCall('card', { html: html });
  try { Host.callStatic('showBubble', ctx); } catch (e) { }
  speech.current = '__card__';
  speech.timer = setTimeout(closeSpeech, 7000);
}
function flushCheer() {
  if (!pendingCheer.length || busy || curWork || speech.current || pendingLink || nativeDshDoneTimer || Date.now()<agentAttentionUntil) return;
  if (Date.now() - lastLinkAt < 4000) return;
  const t = pendingCheer.join('\n'); pendingCheer = [];
  sayText(t, { anim: 'double_jump' });
}
// 小档案页（像素风），写成文件给设置页的 WebView 读
// 档案页用的素材：PNG 序列帧（canvas 逐帧画）
async function arcPic(anim, cls) {
  if(settings.pet.packId!=='clawd'){
    try {
      const p=arcPic.pack||(arcPic.pack=await selectedPack());
      if(!p)throw new Error('Built-in atlas unavailable');
      const t=(p.spr['idle_'+anim]||p.spr[anim]||p.spr.idle)[0];
      const data=encodeURIComponent(JSON.stringify(t)).replace(/'/g,'%27');
      return '<canvas class="spr '+(cls||'')+'" width="'+p.canvas.width+'" height="'+p.canvas.height+'" data-pack="'+data+'" data-smooth="'+(p.canvas.smooth?1:0)+'"></canvas>';
    } catch(e) {petPackError=String(e);}
  }
  if (skinNeo()) {
    let f = NEO_MAP['idle_' + anim] || NEO_MAP[anim];
    if (Array.isArray(f)) f = f[0];
    if (f) {
      let cfg = arcPic.cfg;
      if (!cfg) { try { cfg = JSON.parse(await readText(CFG_DIR + '/sprites/sprites.json')) || {}; } catch (e) { cfg = {}; } arcPic.cfg = cfg; }
      const c = cfg[f] || {};
      return '<canvas class="spr ' + (cls || '') + '" width="' + parseSkinCanvas(cfg._canvas).width + '" height="' + parseSkinCanvas(cfg._canvas).height + '" data-src="sprites/' + f + '.png?v=' + Date.now() +
        '" data-fps="' + (+c.fps || 4) + '" data-loop="' + (c.loop !== false ? 1 : 0) + '" data-hold="' + (c.hold ? c.hold.join(',') : '') + '"></canvas>';
    }
  }
  return '<canvas class="spr ' + (cls || '') + '" width="32" height="32"></canvas>';
}
const ARC_JS = '<script>(function(){var L=[].slice.call(document.querySelectorAll("canvas.spr"));' +
  'L.forEach(function(c){var im=new Image();if(c.dataset.pack){var v=JSON.parse(decodeURIComponent(c.dataset.pack)),i=0,r=v.rect;im.onload=function(){var x=c.getContext("2d");x.imageSmoothingEnabled=c.dataset.smooth==="1";function step(){var f=v.indices[i];x.clearRect(0,0,c.width,c.height);x.drawImage(im,(f%v.cols)*v.frameWidth,Math.floor(f/v.cols)*v.frameHeight,v.frameWidth,v.frameHeight,r[0],r[1],r[2],r[3]);if(c.classList.contains("locked"))return;var wait=v.ms[i];if(i+1<v.indices.length)i++;else if(v.loop)i=0;else return;setTimeout(step,wait);}step();};im.src=v.src.indexOf("@builtin-whale/")===0?(window.__whaleAtlas||{})[v.src.slice(15)]:v.src;return;}im.onload=function(){var x=c.getContext("2d");x.imageSmoothingEnabled=false;' +
  'var fw=c.width,fh=c.height;if(im.naturalHeight!==fh||im.naturalWidth%fw!==0)return;var n=im.naturalWidth/fw,fps=+c.dataset.fps||4,loop=c.dataset.loop==="1",' +
  'h=(c.dataset.hold||"").split(",").filter(Boolean).map(Number),i=0;' +
  'function d(){x.clearRect(0,0,fw,fh);x.drawImage(im,i*fw,0,fw,fh,0,0,fw,fh);}' +
  'function s(){d();var w=1000/fps*(h[i]||1);if(i<n-1){i++;}else if(loop){i=0;}else{setTimeout(function(){i=0;s();},2500);return;}setTimeout(s,w);}' +
  'if(c.classList.contains("locked")){d();return;}s();};im.src=c.dataset.src;});})();</script>';

async function buildArchive() {
  touchDay();
  const L = levelInfo(), cells = 16, on = Math.round(L.pct / 100 * cells);
  let bar = '';
  for (let i = 0; i < cells; i++) bar += '<b' + (i < on ? ' class="on"' : '') + '></b>';
  arcPic.cfg = null; arcPic.pack = null;
  const face = await arcPic(L.lv >= 3 ? 'love' : 'idle', '');
  let tiles = '';
  for (const u of UNLOCKS) {
    const got = stats.unlocked.indexOf(u.anim) >= 0;
    const img = await arcPic(u.anim, got ? '' : 'locked');
    tiles += '<div class="tile' + (got ? '' : ' lock') + '"><div class="pic">' + img + '</div>' +
      '<div class="nm">' + (got ? unlockName(u) : '？？？') + '</div>' +
      '<div class="hw">' + (got ? (u.how || '发呆时') : needGap(u.need)) + '</div></div>';
  }
  const stat = function (k, v) { return '<div class="st"><div class="v">' + v + '</div><div class="k">' + k + '</div></div>'; };
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>' +
    '*{box-sizing:border-box}body{margin:0;padding:6px;background:#FBF6F2;color:#3D2B22;font:13px/1.4 "Courier New",ui-monospace,monospace;letter-spacing:.5px}' +
    '.box{background:#FFFBF7;border:3px solid #3D2B22;box-shadow:4px 4px 0 #E9C8B8;padding:10px;margin-bottom:12px}' +
    '.hd{display:flex;gap:12px;align-items:center}' +
    '.face{width:76px;height:76px;border:3px solid #3D2B22;background:#F7E3D9;display:flex;align-items:center;justify-content:center}' +
    '.face img,.face canvas{width:70px;height:70px;object-fit:contain;image-rendering:pixelated}' +
    '.t1{font-size:18px;font-weight:bold}.t2{color:#D97757;font-weight:bold}.t3{color:#8C7266;font-size:12px}' +
    '.bar{display:flex;gap:2px;margin:8px 0 4px}.bar b{flex:1;height:12px;background:#F2E2D9;border:2px solid #3D2B22}.bar b.on{background:#D97757}' +
    '.sec{font-weight:bold;margin:0 0 8px}.sec:before{content:"▶ ";color:#D97757}' +
    '.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}' +
    '.st{border:2px solid #3D2B22;background:#fff;padding:6px 4px;text-align:center}.st .v{font-size:18px;font-weight:bold;color:#D97757}.st .k{font-size:11px;color:#8C7266}' +
    '.tile{border:2px solid #3D2B22;background:#fff;padding:4px;text-align:center}' +
    '.pic{height:64px;display:flex;align-items:center;justify-content:center;background:#F7E3D9}' +
    '.pic img{height:62px;width:62px}.pic canvas{height:62px;width:62px;object-fit:contain;image-rendering:pixelated}' +
    'canvas[data-smooth="1"]{image-rendering:auto!important}.lock .pic{background:#EDE6E1}.lock img,.lock canvas{filter:brightness(0);opacity:.18}' +
    '.nm{font-weight:bold;font-size:12px;margin-top:3px}.hw{font-size:10px;color:#8C7266}.lock .nm{color:#A88B7D}' +
    '</style></head><body>' +
    '<div class="box"><div class="hd"><div class="face">' + face + '</div><div>' +
    '<div class="t1">CLAWD</div><div class="t2">Lv' + L.lv + ' · ' + L.name + '</div>' +
    '<div class="t3">认识第 ' + daysKnown() + ' 天 · 来过 ' + stats.activeDays + ' 天</div></div></div>' +
    '<div class="bar">' + bar + '</div><div class="t3">' + (L.hi ? 'XP ' + L.xp + ' / ' + L.hi : 'XP ' + L.xp + ' · 已满级') + '</div></div>' +
    '<div class="box"><div class="sec">今天</div><div class="grid">' +
    stat('聊天', stats.day.chats) + stat('被戳', stats.day.pokes) + stat('摸摸', stats.day.longPress) + '</div></div>' +
    '<div class="box"><div class="sec">一共</div><div class="grid">' +
    stat('聊天', stats.chats) + stat('被戳', stats.pokes) + stat('摸摸', stats.longPress) + '</div><div style="height:8px"></div><div class="grid">' +
    stat('熬夜', stats.nights) + stat('图鉴', stats.unlocked.length + '/' + UNLOCKS.length) + stat('认识', daysKnown() + '天') + '</div></div>' +
    '<div class="box"><div class="sec">动作图鉴</div><div class="grid">' + tiles + '</div></div>' +
    (arcPic.pack&&settings.pet.packId==='whale'?'<script>window.__whaleAtlas='+JSON.stringify(BUILTIN_WHALE_ATLAS)+'</script>':'') + ARC_JS + '</body></html>';
  const path = CFG_DIR + '/archive.html';
  await writeText(path, html);
  return { path: path, level: L, unlocked: stats.unlocked.length, total: UNLOCKS.length, next: nextUnlock() };
}

// ==================== 交互 ====================
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// 当前皮肤的显示名：导入的 petpack 用 name/displayName，内置鲸鱼用 pet.json 的 displayName。
// 没名字（或只剩 id slug）就返回空串，由调用方退回不带名字的说法。名字限 24 字。
function petName() {
  const m = activePackMeta;
  const n = String((m && m.name) || '').trim();
  if (!n || n === String(m.id || '')) return '';
  return Array.from(n).slice(0, 24).join('');
}
// 宠物包提供的发言设定（pet.json / pack.json 的 speech 字段），没有就是 {}。
function petSpeech() {
  return (activePackMeta && activePackMeta.speech) || {};
}
// 标记前缀 emoji：包里的 speech.emoji → 默认 😋
function petEmoji() {
  return String(petSpeech().emoji || '😋');
}
// 发言文本优先级：用户在设置里改过 > 宠物包提供 > 插件默认
function speechLines(settingKey) {   // settingKey: 'lines' | 'rapidLines'
  const packKey = settingKey === 'lines' ? 'poke' : 'rapid';
  const def = DEFAULTS.poke[settingKey];
  const user = settings.poke && settings.poke[settingKey];
  if (Array.isArray(user) && user.length && user !== def) return user;
  const pack = petSpeech()[packKey];
  if (Array.isArray(pack) && pack.length) return pack;
  return def;
}
function speechChatTitle() {
  const c = settings.chat || {};
  if (c.chatTitle && c.chatTitle !== DEFAULTS.chat.chatTitle) return c.chatTitle;   // 用户改过
  const pack = petSpeech().chatTitle;
  if (pack) return pack;
  const who = petName();
  if (who) return petEmoji() + ' ' + who;
  return c.chatTitle || DEFAULTS.chat.chatTitle;
}

function openInput() {
  stopSpeech();
  const who = petName();
  bubbleCall('input', { title: busy ? (who ? who + ' 还在想上一句…' : '还在想上一句…') : (who ? '跟 ' + who + ' 说点什么' : '说点什么'), draft: draft });
  try { Host.callStatic('setInputMode', ctx, true); } catch (e) { hostError = 'setInputMode: ' + e; }
}

function onPoke(n) {
  const now = Date.now();
  for (let i = 0; i < n; i++) pokeWindow.push(now);
  pokeWindow = pokeWindow.filter(function (t) { return now - t < 3000; });
  // 正在说话时，戳 = 催下一条 / 已说完则收起
  if (speech.current) { nextSegment(); return; }
  if (busy) return;
  const P = settings.poke;
  if (pokeWindow.length >= P.rapidCount) {
    pokeWindow = [];
    const rl = pick(speechLines('rapidLines'));   // 连戳：按台词情绪来（别戳了=生气，头好晕=转晕），默认生气
    sayText(rl, { anim: lineMood(rl) || 'annoyed' });
  } else if (pokeWindow.length === 2) {
    // 戳第二下：不再撒花，继续疑惑就好
  } else if (Math.random() < 0.45) {
    const line = pick(speechLines('lines'));
    const m = lineMood(line);   // 台词有情绪就换成对应动作，没有就让疑惑接着播
    setTimeout(function () { if (!speech.current && !busy) sayText(line, m ? { anim: m } : { quiet: true }); }, 1100);
  }
}

function onTick() {
  if (!hostReady) return;
  let ev;
  try { ev = JSON.parse(String(Host.callStatic('consumeEvent', ctx))); }
  catch (e) { lastTickError = 'consumeEvent: ' + e; return; }
  if (ev.poke || ev.doubleTap || ev.longPress || ev.dragEnd || (ev.submits && ev.submits.length) || ev.bubbleTap || ev.inputClosed) {
    lastEvent = { at: Date.now(), ev: ev };
  }
  if (ev.submits && ev.submits.length) {
    try { Host.callStatic('setInputMode', ctx, false); } catch (e) { }
    draft = '';
    const text = ev.submits.join('\n');
    sendToChat(text);
  }
  if (ev.doubleTap) openInput();
  if (ev.poke) { bump('poke', ev.poke); onPoke(ev.poke); }
  if (ev.longPress) { bump('longPress').then(function () { showStatusCard(); flushCheer(); }); }
  if (Date.now() - lastStatsSync > 15000) syncStats();
  flushCheer();
  if (ev.bubbleTap) {
    if (speech.current) nextSegment();
  }
  if (ev.inputClosed && !busy && !(ev.submits && ev.submits.length)) {
    try { Host.callStatic('hideBubble', ctx); } catch (e) { }
  }
  watchdog();
  if(agentAttentionUntil&&Date.now()>=agentAttentionUntil){agentAttentionUntil=0;if(pendingLink&&!curWork)flushLink();}
  checkBattery();
  if (ev.dragEnd) {
    settings.pet.x = ev.dragEnd.x; settings.pet.y = ev.dragEnd.y;
    settings.pet.startMode = ev.dragEnd.mode === 'mini' ? 'mini:' + ev.dragEnd.side : 'free';
    saveSettings();
  }
}

// ==================== 初始化 ====================
async function init() {
  initAt=Date.now(); initError=''; initStage='load_native_host';
  if(!(await ensureHost()))throw new Error(hostError);
  initStage='load_settings';
  await loadSettings();
  if (settings.chat.followLatest) followLatestChat();
  initStage='ensure_sprites';
  try { await ensureSprites(); } catch (e) { spriteInfo = 'error: ' + e; }
  initStage='load_stats';
  try { await loadStats(); } catch (e) { lastTickError = 'stats: ' + e; }
  initStage='check_pack_inbox';
  if(hostReady) await checkPackInbox();
  initStage='show_pet';
  if (settings.pet.visible !== false) {
    const r = await showPet();
    if (!r.ok) throw new Error(r.error || 'show failed');
  }
  if (!pollTimer) {
    pollTimer = setInterval(function () {
      try { onTick(); } catch (e) { lastTickError = String(e); }
    }, TICK_MS);
  }
  initStage='ready';
}
function ensureInit() {
  if (!initPromise) {
    initPromise = init().catch(function (e) { initError=String(e); initPromise = null; hostError = String(e); throw e; });
  }
  return initPromise;
}

// ==================== IPC ====================
function initSnapshot() {
  return {stage:initStage,error:initError,startedAt:initAt,settingsLoaded:!!settings,hostReady:hostReady};
}
function waitForInit() {
  return new Promise(function(resolve,reject){
    const timer=setTimeout(function(){reject(new Error('Initialization still pending: '+initStage));},8000);
    ensureInit().then(function(v){clearTimeout(timer);resolve(v);},function(e){clearTimeout(timer);reject(e);});
  });
}
function reg(name, fn) {
  ToolPkg.ipc.on('clawd.' + name, async function (payload, meta) {
    try {
      // Diagnostic queries must never wait on resources or the overlay.
      if (name!=='status' && name!=='ping' && !(name==='get_config'&&settings)) await waitForInit();
      const value=await fn(payload||{},meta);
      return value===undefined||value===null ? {ok:false,error:'Empty IPC handler result',channel:'clawd.'+name,version:PACKAGE_VERSION,init:initSnapshot()} : value;
    }catch(e){return {ok:false,error:String(e),channel:'clawd.'+name,version:PACKAGE_VERSION,init:initSnapshot()};}
  });
}
reg('ping',function(){return {ok:true,version:PACKAGE_VERSION,stage:'main_ipc',init:initSnapshot()};});

reg('petpack_import', async function () {
  const meta=await importInbox(true);if(!meta)return {ok:false,error:'未找到 pet-import.zip，请检查文件位置和访问权限'};
  const result=await refreshPetPack();if(!result.ok)return result;return {ok:true,meta:meta,id:settings.pet.packId};
});
reg('petpack_select', async function(p) {
  await selectPetPack(String(p.id||''));return await refreshPetPack();
});
reg('petpack_list', async function(){
  const packs = [{id:'clawd', name:'小螃蟹 Clawd', builtin:true, format:'clawd'}];
  if (BUILTIN_WHALE && BUILTIN_WHALE_ATLAS) {
    const m = BUILTIN_WHALE.manifest;
    packs.push({id:'whale', name:m.displayName || m.name || m.id || '溟月', builtin:true, format:BUILTIN_WHALE.format});
  }
  const active = settings.pet.packId;
  let warning = '';
  try {
    const listing = await Tools.Files.list(CFG_DIR+'/petpacks');
    if (!listing || listing.success === false) throw new Error(listing && listing.error || '无法读取宠物包目录');
    for (const entry of listing.entries || []) {
      const id = entry.name;
      if (!/^[a-f0-9]{64}$/.test(id)) continue;
      try {
        const {meta} = await readPetPack(id);
        packs.push({id, name:meta.name, format:meta.format});
      } catch(e) { warning = '部分宠物包无法读取，请检查文件或重新导入'; }
    }
  } catch(e) {
    if (!NOT_EXIST_RE.test(String(e))) warning = '无法读取外部宠物包，请检查文件访问权限';
  }
  return {ok:true,active,packs,warning};
});
reg('status', async function () {
  return {
    ok: true, version: PACKAGE_VERSION, init: initSnapshot(), hostReady: hostReady, hostError: hostError, lastTickError: lastTickError,
    native: hostReady ? nativeState() : null, busy: busy,
    pageWorkSync: hostReady ? agentWorkState() : null,
    speaking: speech.current, queue: speech.queue.length,
    chat: settings ? settings.chat : null, lastReplyAt: lastReply.at, lastEvent: lastEvent,
    work: curWork, watch: watchInfo, link: linkInfo, battery: batteryInfo, sprites: spriteInfo, petPack:{id:settings&&settings.pet?settings.pet.packId||'default':null,meta:activePackMeta,error:petPackError}, migrate: migrateInfo, runtimeHook: watchInfo.nativeEvents > 0 ? 'receiving' : watchInfo.fallbackEvents > 0 ? 'fallback_receiving' : runtimeHookStatus.indexOf('failed:') === 0 ? 'registration_failed' : 'no_events_yet',
    runtimeHookStatus: watchInfo.nativeEvents ? 'observed' : runtimeHookStatus !== 'not_registered' ? runtimeHookStatus : typeof ToolPkg.registerChatRuntimeHook !== 'function' ? 'unavailable_in_this_context' : 'registration_not_observed_in_this_context',
    toolLifecycleHookStatus: watchInfo.toolEvents ? 'observed' : toolLifecycleHookStatus !== 'not_registered' ? toolLifecycleHookStatus : 'registration_not_observed_in_this_context',
    hookRegistrationLocal: {runtime:runtimeHookStatus,tool:toolLifecycleHookStatus},
    runtimeHookAvailable: typeof ToolPkg.registerChatRuntimeHook === 'function',
    toolLifecycleHookAvailable: typeof ToolPkg.registerToolLifecycleHook === 'function',
    watchCompatibility: { source: watchInfo.nativeEvents ? 'chat_runtime' : watchInfo.fallbackEvents ? 'compatibility' : 'none', toolScope: 'chatId if available; otherwise all only', completion: 'message completion candidate + drained tools + 1.5s debounce; not a native turn end', busyMetric: watchInfo.nativeEvents ? (packMotion()?'active_conversations':'turn_total') : 'binary_working', activeTools:fallbackActiveCount(), openTurns:Object.keys(fallbackWatch.turns).length, inferredToolAttribution:true },
    sprReady: sprSrc ? !sprErr : null, sprSrc: sprSrc, sprErr: sprErr,
    chatService: chatServiceState, chatFail: chatFail,
    chatApi: Tools.Chat ? Object.keys(Tools.Chat).join(',') : '(no Tools.Chat)',
    settingsState: settingsState, settingsSaved: settingsSaved, statsState:statsState, statsSaved:statsSaved,
    storage:{backend:'app_private_java',migration:stateMigration}, gallery: galleryState, writeErr: writeFailsStr()
  };
});
reg('get_config', async function () {
  if (settings.chat.followLatest && !busy) await followLatestChat();
  return { ok: true, settings: settings };
});
reg('archive', async function () {
  if (!stats) await loadStats(); else await syncStats();
  const a = await buildArchive();
  return { ok: true, url: 'file://' + a.path + '?t=' + Date.now(), level: a.level, unlocked: a.unlocked, total: a.total,
           next: a.next, today: stats.day, totals: { chats: stats.chats, pokes: stats.pokes, longPress: stats.longPress,
           nights: stats.nights, days: daysKnown(), activeDays: stats.activeDays } };
});
reg('set_config', async function (p) {
  const pageCfg = function () { return JSON.stringify([settings.pet, settings.idle]); };
  const before = pageCfg();
  const previousWatch = settings.watch || {};
  settings = deepMerge(settings, p.patch || {});
  const chatPatch = p.patch && p.patch.chat;
  if (chatPatch && 'chatId' in chatPatch && !('followLatest' in chatPatch)) {
    settings.chat.followLatest = false;
    settings.chat.boundTitle = '';
  }
  if (chatPatch && chatPatch.followLatest) await followLatestChat();
  if (settings.watch.enabled === false || previousWatch.scope !== settings.watch.scope) { cancelNativeDshDone(); agentAttentionUntil=0; resetFallbackWatch(); setWork(null); }
  const saved=await saveSettings();
  // 设置页改了标签提示词：同步环境变量镜像，和输入菜单开关保持一致
  const pl = (p.patch && p.patch.link) || null;
  if (pl && ('tagPrompt' in pl || 'tag' in pl)) {
    try { await Tools.SoftwareSettings.writeEnvironmentVariable(PROMPT_ENV, promptEnabled() ? 'true' : 'false'); } catch (e) { }
  }
  if (pl && 'promptMode' in pl) {
    try { await Tools.SoftwareSettings.writeEnvironmentVariable('CLAWD_TAG_PROMPT_MODE', promptMode()); } catch (e) { }
  }
  if (hostReady) pushConfig();
  // 睡眠时间等写进页面的配置需要重建页面
  if (pageCfg() !== before && settings.pet.visible !== false && hostReady) {
    try { const html = await buildPetHtml(); pushConfig(); Host.callStatic('setPetHtml', ctx, html, 'file://' + CFG_DIR + '/'); } catch (e) { }
    setTimeout(resyncPet, 600);
  }
  return { ok: true, settings: settings, persisted:saved, storageError:saved?'':settingsSaved };
});
reg('show', async function () {
  settings.pet.visible = true; await saveSettings();
  return await showPet();
});
reg('hide', async function () {
  settings.pet.visible = false; await saveSettings();
  hidePet();
  return { ok: true };
});
reg('reload', async function () {
  hidePet();
  await sleep(300);
  if(!(await ensureHost(true)))return {ok:false,error:hostError};
  await loadSettings();
  if (settings.chat.followLatest) followLatestChat();
  try { await ensureSprites(); } catch (e) { spriteInfo = 'error: ' + e; }
  if(hostReady) await checkPackInbox();
  if(settings.pet.visible===false)return {ok:true};
  return await showPet();
});
reg('say', async function (p) {
  if (!hostReady) return { ok: false, error: 'host not ready' };
  const segs = p.segments && p.segments.length ? p.segments : splitSegments(cleanReply(p.text || ''));
  if (!segs.length) return { ok: false, error: 'empty' };
  speak(segs, { anim: p.anim || '' });
  return { ok: true, segments: segs.length };
});
reg('play', async function (p) {
  petPlay(String(p.name || 'happy'), p.durationMs | 0 || 3000);
  return { ok: true };
});
reg('mode', async function (p) {
  try { Host.callStatic('setMode', ctx, String(p.mode || 'free')); } catch (e) { return { ok: false, error: String(e) }; }
  return { ok: true };
});
reg('send', async function (p) {
  if (!p.text) return { ok: false, error: 'empty' };
  return await sendToChat(String(p.text));
});
reg('open_input', async function () { openInput(); return { ok: true }; });
reg('list_chats', async function () {
  const r = await Tools.Chat.listChats({ limit: 50, sort_by: 'updatedAt', sort_order: 'desc' });
  return { ok: true, currentChatId: r.currentChatId,
    chats: (r.chats || []).map(function (c) { return { id: c.id, title: c.title, messageCount: c.messageCount, updatedAt: c.updatedAt }; }) };
});
reg('bind_chat', async function (p) {
  if (p.create) {
    const created = await Tools.Chat.createNew(undefined, false, settings.chat.roleCardId || undefined);
    if (!created || !created.chatId) return { ok: false, error: 'create failed' };
    try { await Tools.Chat.updateTitle(created.chatId, p.title || speechChatTitle()); } catch (e) { }
    setBinding(settings.chat, created.chatId, p.title || speechChatTitle());
  } else {
    setBinding(settings.chat, String(p.chatId || ''), p.title);
  }
  settings.chat.followLatest = false;
  const saved=await saveSettings();
  return { ok: true, chatId: settings.chat.chatId, persisted:saved, storageError:saved?'':settingsSaved };
});
reg('last_reply', async function () { return { ok: true, reply: lastReply }; });
reg('test_filter', async function (p) {
  const c = cleanReply(p.text || '');
  return { ok: true, clean: c, segments: splitSegments(c) };
});

// ==================== 入口 ====================
function registerToolPkg() {
  const hooks = [
    ['clawd_app_create', 'application_on_create'],
    ['clawd_app_foreground', 'application_on_foreground'],
    ['clawd_activity_resume', 'activity_on_resume']
  ];
  for (const h of hooks) {
    try { ToolPkg.registerAppLifecycleHook({ id: h[0], event: h[1], function: onLifecycle }); }
    catch (e) { hostError = 'hook ' + h[1] + ': ' + e; }
  }
  // 优先原生运行时钩子；仅在注册失败时安装兼容工具监听（避免在正常环境拦截每个工具）。
  try {
    if (typeof ToolPkg.registerChatRuntimeHook !== 'function') throw new Error('registerChatRuntimeHook unavailable');
    ToolPkg.registerChatRuntimeHook({ id: 'clawd_chat_runtime', function: onChatRuntimeHook });
    runtimeHookStatus = 'registered';
    toolLifecycleHookStatus = 'not_needed';
  } catch (e) {
    runtimeHookStatus = 'failed: ' + e;
    try {
      if (typeof ToolPkg.registerToolLifecycleHook !== 'function') throw new Error('registerToolLifecycleHook unavailable');
      ToolPkg.registerToolLifecycleHook({ id: 'clawd_tool_lifecycle', function: onToolLifecycleHook });
      toolLifecycleHookStatus = 'registered';
    } catch (err) { toolLifecycleHookStatus = 'failed: ' + err; }
  }
  // 标签联动：消息落库 → 读 <clawd>/moodlet；系统提示词 → 告诉 AI 有 <clawd>；渲染 → 主对话卡片
  try { ToolPkg.registerChatMessageHook({ id: 'clawd_chat_message', function: onChatMessageHook }); }
  catch (e) { linkInfo.hookError = 'message: ' + e; }
  try { ToolPkg.registerSystemPromptComposeHook({ id: 'clawd_system_prompt', function: onSystemPromptHook }); }
  catch (e) { linkInfo.hookError = 'prompt: ' + e; }
  try { ToolPkg.registerXmlRenderPlugin({ id: 'clawd_xml_tag', tag: 'clawd', function: onXmlRender }); }
  catch (e) { linkInfo.hookError = 'xml: ' + e; }
  try { ToolPkg.registerInputMenuTogglePlugin({ id: 'clawd_prompt_menu', function: onInputMenuToggle }); }
  catch (e) { linkInfo.hookError = 'menu: ' + e; }
  try { ToolPkg.registerPromptInputHook({ id: 'clawd_prompt_input', function: onPromptInput }); }
  catch (e) { linkInfo.hookError = 'input: ' + e; }
  try {
    const ui = require('./ui/settings/index.ui.js');
    const Screen = ui && (ui.default || ui);
    // 设置 → 工具箱
    ToolPkg.registerToolboxUiModule({
      id: 'clawd_settings', runtime: 'compose_dsl', screen: Screen, params: {},
      title: { zh: 'Clawd 桌宠设置', en: 'Clawd Settings' }
    });
  } catch (e) { hostError = 'registerUi: ' + e; }
  try {
    // 小档案 → 侧边栏
    const au = require('./ui/archive/index.ui.js');
    const Archive = au && (au.default || au);
    ToolPkg.registerUiRoute({
      id: 'clawd_archive', route: 'toolpkg:clawd_pet:ui:clawd_archive',
      runtime: 'compose_dsl', screen: Archive, params: {},
      title: { zh: 'Clawd 小档案', en: 'Clawd Archive' }
    });
    ToolPkg.registerNavigationEntry({
      id: 'clawd_archive_entry', route: 'toolpkg:clawd_pet:ui:clawd_archive',
      surface: 'main_sidebar_plugins', title: { zh: 'Clawd 小档案', en: 'Clawd' },
      icon: 'pets', order: 31
    });
  } catch (e) { hostError = 'registerArchive: ' + e; }

  if (!started) {
    started = true;
    setTimeout(function () { tryBoot(0); }, 1200);
  }
  return true;
}

let bootTimer = null;
function tryBoot(attempt) {
  ensureInit().then(function () {
    if (settings.pet.visible === false) return;
    const st = nativeState();
    if (!st || !st.visible) return showPet();
  }).catch(function () {
    if (attempt >= 24 || bootTimer) return;
    bootTimer = setTimeout(function () { bootTimer = null; tryBoot(attempt + 1); }, 5000);
  });
}
function onLifecycle() { try { tryBoot(0); } catch (e) { } return { ok: true }; }
let runtimeHookStatus = 'not_registered';
function onChatRuntimeHook(event) {
  watchInfo.nativeEvents++;
  if (watchInfo.nativeEvents === 1) { resetFallbackWatch(); agentAttentionUntil=0; }
  // 钩子可能在桌宠初始化前就来，先确保启动，但不阻塞
  if (!settings) { try { tryBoot(0); } catch (e) { } return { ok: true }; }
  onChatRuntime(event);
  return { ok: true };
}

function onChatMessageHook(event) {
  if (!settings) { try { tryBoot(0); } catch (e) { } return { ok: true }; }
  onChatMessage(event);
  try { onFallbackChatMessage(event); } catch (e) { watchInfo.fallbackError = String(e); }
  return { ok: true };
}
function onSystemPromptHook(event) {
  return onSystemPrompt(event);
}

exports.registerToolPkg = registerToolPkg;
exports.onChatMessageHook = onChatMessageHook;
exports.onSystemPromptHook = onSystemPromptHook;
exports.onXmlRender = onXmlRender;
exports.onInputMenuToggle = onInputMenuToggle;
exports.onPromptInput = onPromptInput;
exports.onLifecycle = onLifecycle;
exports.onChatRuntimeHook = onChatRuntimeHook;
exports.onToolLifecycleHook = onToolLifecycleHook;