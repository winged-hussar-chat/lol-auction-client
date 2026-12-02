import assert from 'node:assert/strict';
import {handler,headers} from '../core.mjs';

const records=new Map([['MAIN',{data:null,revision:0}]]);
const db={
 latestRoom:()=>[...records.keys()].at(-1),
 createRoom:(room,data)=>!records.has(room) && Boolean(records.set(room,{data,revision:0})),
 unfinished:()=>[...records.keys()].filter(code=>code!=='MAIN').map(code=>({code})),
 load:room=>records.get(room),
 save(revision,data,room) {
  if(records.get(room).revision!==revision) return false;
  records.set(room,{revision:revision+1,data});return true;
 }
};
const handle=handler('','','');
async function call(path,credentials,body,expected=200) {
 const response=await handle(new Request('http://test/'+path,{method:body?'POST':'GET',headers:credentials,body:body&&JSON.stringify(body)}),{HOST_PASSWORD:'test'},db);
 const result=await response.json();assert.equal(response.status,expected,JSON.stringify(result));return result;
}
const auth=({room,token})=>({'x-session':token,'x-room':room});
const host=auth(await call('join',{'x-host-password':'test'},{}));
const teams=['otto','波旁','咕咕嘎嘎','leaper','懒羊羊','秋天','蓝泽','元方','魅魔','长门'].map(id=>({id,budget:['懒羊羊','长门'].includes(id)?17:15}));
const rows=[[...headers,'不能同队选手'],...Array.from({length:42},(_,i)=>['p'+i,'上','中','钻石','测试',i===0?'p1':''])];
rows.splice(3,0,[]); // Both opening players conflict, whichever is drawn first.
const preset=await call('state',host);
assert.deepEqual(preset.teams.map(t=>[t.id,t.balance]),teams.map(t=>[t.id,t.budget]));
await call('setup',host,{rows});
const join=id=>call('join',{'x-room':'MAIN','x-captain':encodeURIComponent(id)},{});
await call('join',{'x-room':'MAIN','x-captain':'otto'},{},409);
await call('start',host,{});
await call('join',{'x-room':'MAIN','x-captain':'unknown'},{},403);
const captains=[];
for(const t of teams) {
 const c=auth(await join(t.id));
 captains.push(c);
 const state=await call('state',c);
 assert.equal(state.team.id,t.id);
 assert.equal(state.team.balance,t.budget);
 assert.equal(state.paused,captains.length<10);
}
const opening=await call('state',host);
assert.equal(opening.current.group,'钻石大师组');
assert.equal(opening.upcoming.length,1);
assert.deepEqual([opening.current.id,...opening.upcoming].sort(),['p0','p1']);
assert.deepEqual((await call('state',captains[1])).upcoming,opening.upcoming);
await call('bid',captains[0],{round:1,price:4});
const before=await call('state',host);
assert.equal(before.received,1);
const record=records.get('MAIN'),snapshot=JSON.parse(record.data);
snapshot.teams[1].lastSeen-=16000;
record.data=JSON.stringify(snapshot);
await call('bid',captains[1],{round:1,price:3},409);
const paused=await call('state',host);
assert.equal(paused.paused,true);
assert.deepEqual(paused.offline,['波旁']);
await call('resume',host,{},409);
await join('波旁');
const restored=auth(await join('otto'));
const state=await call('state',restored);
assert.equal(state.paused,true);assert.equal(state.submitted,true);
assert.equal(state.round,before.round);assert.equal(state.current.id,before.current.id);
assert.deepEqual(state.offline,[]);
await call('resume',restored,{},403);
const hostAgain=auth(await call('join',{'x-room':'MAIN','x-host-password':'test'},{}));
await call('resume',hostAgain,{});
await call('bid',restored,{round:1,price:7},400);
for(const c of captains.slice(1)) await call('bid',c,{round:1,price:null});
assert.equal((await call('state',restored)).team.balance,11);
const captainView=await call('state',restored),hostView=await call('state',host);
assert.equal(captainView.current.id,opening.upcoming[0]);
assert.deepEqual(captainView.upcoming,[]);
assert.deepEqual(captainView.teams,hostView.teams);
assert.deepEqual(captainView.results,hostView.results);
assert.deepEqual(captainView.previousRound,hostView.previousRound);
assert.equal(captainView.teamLabel,'otto');
assert.equal(captainView.teams[4].balance,17);
assert(!('entryCodes' in captainView));
for(const v of [captainView,hostView])assert(!JSON.stringify(v).includes('"avoid"'));
await call('bid',restored,{round:2,price:7});
for(const [i,c] of captains.slice(1).entries()) await call('bid',c,{round:2,price:i===0?3:null});
const settled=await call('state',restored);
assert.equal(settled.results.at(-1).winner,'波旁');
assert.equal(settled.results.at(-1).price,3);
assert.equal(settled.current.group,'普通组');
assert.equal(settled.upcoming.length,39);
assert.deepEqual(settled.upcoming,(await call('state',host)).upcoming);
assert(!JSON.stringify(settled).includes('"avoid"'));
await call('new-room',restored,{},403);
const other=auth(await call('new-room',hostAgain,{}));
assert.equal((await call('state',other)).phase,'setup');
assert.equal((await call('state',hostAgain)).round,3);
await call('state',{...restored,'x-room':other['x-room']},undefined,403);
assert.deepEqual(new Set((await call('rooms',hostAgain,{})).rooms),new Set(['MAIN',other['x-room']]));
console.log('Room timeout, locked bids, reconnect, host resume and independent rooms passed.');


// Formal MAIN continues at round 3. Keep the captains online except for the simulated drop.
const realNow=Date.now;
let clock=realNow();
Date.now=()=>clock;
try {
 const heartbeat=async()=>{for(const c of captains) await call('state',c);};
 await heartbeat();
 for(const c of captains.slice(0,4)) await call('bid',c,{round:3,price:null});
 assert.equal((await call('state',host)).deadline,null);
 await call('bid',captains[4],{round:3,price:2});
 assert.equal((await call('state',host)).deadline,clock+15000);
 await call('leave',captains[4],{});
 assert.equal((await call('state',host)).paused,false);
 clock+=15000;
 const manual=await call('state',host);
 assert.equal(manual.hostEntry,true);
 assert.equal(manual.round,3);
 assert.equal(manual.received,5);
 assert.equal(manual.deadline,null);
 clock+=180000;
 assert.equal((await call('state',host)).received,5);
 await call('proxy-bid',captains[6],{round:3,captain:teams[5].id,price:7},403);
 await call('proxy-bid',host,{round:3,captain:teams[5].id,price:8},400);
 await call('proxy-bid',host,{round:3,captain:teams[5].id,price:7});
 await call('bid',captains[5],{round:3,price:1},400);
 await call('bid',captains[6],{round:3,price:null});
 await call('proxy-bid',host,{round:3,captain:teams[6].id,price:3},400);
 for(const t of teams.slice(7)) await call('proxy-bid',host,{round:3,captain:t.id,price:null});
 const next=await call('state',host);
 assert.equal(next.round,4);
 assert.equal(next.results.at(-1).price,7);
 assert.equal(next.results.at(-1).winner,teams[5].id);
 assert.deepEqual(next.previousRound.byHost,[teams[5].id,...teams.slice(7).map(t=>t.id)]);
 assert.equal(next.paused,true);
 await call('host-entry',host,{round:4});
 await call('host-entry',host,{round:3},409);
 for(const t of teams) await call('proxy-bid',host,{round:4,captain:t.id,price:null});
 await heartbeat();
 await call('resume',host,{});
 for(let round=5;round<=7;round++) {
  for(const [i,c] of captains.entries()) await call('bid',c,{round,price:i===0?1:null});
 }
 assert.equal((await call('state',host)).teams[0].roster.length,4);
 await call('leave',captains[0],{});
 const full=await call('state',host);
 assert.equal(full.paused,false);
 assert.equal(full.expected,9);
 assert(!full.pendingCaptains.includes('otto'));
 for(const c of captains.slice(1,5))await call('bid',c,{round:8,price:null});
 assert.equal((await call('state',host)).deadline,null);
 await call('bid',captains[5],{round:8,price:null});
 assert.equal((await call('state',host)).deadline,clock+15000);
} finally {Date.now=realNow;}
console.log('Half threshold, unlimited manual entry, permission, duplicate protection, early delegate and full-team departure passed.');
