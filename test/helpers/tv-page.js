'use strict';
// The whole TV page, run as written: every script it loads, its own key handling, fake elements and a clock the test
// moves. `sent` is what the TV told the Mac; msg() is the Mac speaking; press() is the remote.
const fs = require('fs'), vm = require('vm'), path = require('path');
const D = path.join(__dirname, '../../webos-receiver');
const html = fs.readFileSync(path.join(D, 'index.html'), 'utf8');
function tv(){
  let now=1e6; const timers=[]; const doc={activeElement:null,listeners:{},hidden:false,visibilityState:'visible',cookie:''}; const els={};
  function make(id){const cl=new Set();const L={};const o={id,tagName:'BUTTON',textContent:'',hidden:new RegExp('id="'+id+'"[^>]*\\shidden').test(html),style:{setProperty(){}},children:[],scrollTop:0,dataset:{},disabled:false,L,
    classList:{add(...a){a.forEach(x=>cl.add(x))},remove(...a){a.forEach(x=>cl.delete(x))},contains:x=>cl.has(x),toggle(x,v){v?cl.add(x):cl.delete(x)}},
    focus(){doc.activeElement=o},blur(){if(doc.activeElement===o)doc.activeElement=doc.body},click(){(L.click||[]).forEach(f=>f({target:o}));if(o.onclick)o.onclick({target:o})},
    appendChild(c){o.children.push(c);return c},removeChild(c){o.children=o.children.filter(x=>x!==c)},get firstChild(){return o.children[0]||null},setAttribute(){},removeAttribute(){},getAttribute(){return null},
    addEventListener(t,f){(L[t]=L[t]||[]).push(f)},removeEventListener(t,f){L[t]=(L[t]||[]).filter(x=>x!==f)},getBoundingClientRect:()=>({left:0,top:0,width:1000,height:10}),querySelector:()=>null,querySelectorAll:()=>[],contains:()=>false,
    set innerHTML(_){o.children=[]},get innerHTML(){return ''}};return o;}
  const el=id=>els[id]||(els[id]=make(id));
  Object.assign(doc,{getElementById:el,createElement:()=>make(''),documentElement:make('html'),body:make('body'),head:make('head'),querySelector:()=>null,querySelectorAll:()=>[],addEventListener(t,f){(doc.listeners[t]=doc.listeners[t]||[]).push(f)},removeEventListener(){}});
  const v=el((html.match(/<video[^>]*id="([^"]+)"/)||[])[1]||'video'); Object.assign(v,{currentTime:100,duration:3000,paused:false,ended:false,readyState:4,buffered:{length:0},seekable:{length:0},textTracks:[],audioTracks:[],play(){v.paused=false;return Promise.resolve()},pause(){v.paused=true},load(){}});
  const store={}; const socks=[]; const images=[]; // every picture the page asked for: {src, onload, onerror}
  function Img(){images.push(this)}
  function WS(u){this.readyState=1;this.sent=[];socks.push(this)} WS.OPEN=1;WS.prototype.send=function(s){this.sent.push(JSON.parse(s))};WS.prototype.close=function(){};
  class FD extends Date{constructor(...a){a.length?super(...a):super(now)} static now(){return now}}
  const add=(f,ms,rep)=>{timers.push({f,at:now+(ms||0),rep,ms,id:timers.length+1});return timers.length};
  const clr=i=>{const t=timers.find(x=>x.id===i);if(t)t.dead=true};
  const w={document:doc,localStorage:{getItem:k=>k in store?store[k]:null,setItem(k,x){store[k]=String(x)},removeItem(k){delete store[k]}},WebSocket:WS,Date:FD,setTimeout:(f,m)=>add(f,m),setInterval:(f,m)=>add(f,m,true),clearTimeout:clr,clearInterval:clr,
    navigator:{userAgent:'x',language:'en',onLine:true},location:{search:'',hostname:'',href:''},XMLHttpRequest:function(){this.open=this.send=this.setRequestHeader=()=>{}},addEventListener(){},removeEventListener(){},requestAnimationFrame:f=>add(()=>f(now),16),cancelAnimationFrame:clr,console:{log(){},warn(){},error(){}},crypto:require('crypto').webcrypto,matchMedia:()=>({matches:true}),performance:{now:()=>now},getComputedStyle:()=>({}),close(){},screen:{},Image:Img,fetch:()=>new Promise(()=>{})};
  w.window=w;w.self=w;w.global=undefined; vm.createContext(w);
  for(const s of html.matchAll(/<script src="([^"]+)"><\/script>/g)){const f=path.join(D,s[1]);if(fs.existsSync(f))vm.runInContext(fs.readFileSync(f,'utf8'),w,{filename:s[1]});}
  for(const s of html.matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInContext(s[1],w,{filename:'page.js'});
  const sent=[]; w.__sent=sent; vm.runInContext('send=function(t,f){__sent.push([t,f]);return true}; authed=true; macLinked=true; if(launch&&launch.skip)launch.skip();',w);
  const run=c=>vm.runInContext(c,w);
  const K=run('KEY');
  const press=k=>{const e={keyCode:K[k]||k,target:doc.activeElement||doc.body,preventDefault(){},stopPropagation(){}};doc.listeners.keydown.forEach(f=>f(e))};
  const tick=ms=>{const end=now+ms;for(;;){const t=timers.filter(x=>!x.dead&&x.at<=end).sort((a,b)=>a.at-b.at)[0];if(!t)break;now=Math.max(now,t.at);if(t.rep)t.at=now+Math.max(1,t.ms);else t.dead=true;t.f()}now=end};
  const msg=m=>{w.__m=m;run('onMessage(__m)')};
  return {w,el,v,run,press,tick,msg,sent,images,focus:()=>doc.activeElement&&doc.activeElement.id};
}
// A film playing, with an episode list and two subtitle tracks.
function film(t,id='m1'){t.msg({type:'load',mediaId:id,url:'http://x/a.m3u8',title:'Show.S01E01.mkv',startSec:0});(t.v.L.loadedmetadata||[]).slice().forEach(f=>f({}));(t.v.L.playing||[]).forEach(f=>f({}));t.v.paused=false;
  t.msg({type:'episodes',mediaId:id,now:0,show:'Show',season:'S01',items:['E1','E2','E3'].map((x,n)=>({label:x,n:n+1}))});
  t.run("trackInventory={audio:[{id:'a0',lang:'en',selected:true}],subtitles:[{id:'s1',lang:'en',selected:true},{id:'s2',lang:'fr'}]}");t.sent.length=0}
// The one message box over a film: its two lines, or null.
const said = (t) => t.el('note').hidden ? null : [t.el('note-t').textContent, t.el('note-h').textContent];
// The torrent has run dry: the Mac says so every 2 s, and after a minute the TV asks.
function starve(t, sec, id = 'm1') { t.v.readyState = 2; for (let i = 0; i < sec / 2; i++) { t.msg({ type: 'download', mediaId: id, rate: 0, sources: 0 }); t.tick(2000); } }
module.exports = { tv, film, said, starve };
