import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import XLSX from 'xlsx';
import {change,handler} from '../core.mjs';
const book=XLSX.read(readFileSync('fixtures/auction-test.xlsx'));
const rows=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1,raw:false,defval:null});
let revision=0,data=null;
const db={load:()=>({revision,data}),save:(rev,next)=>{if(rev!==revision)return false; data=next;revision++;return true}};
const run=handler('','');
const call=async(route,body,id,expectedStatus=200)=>{
 const r=await run(new Request('http://test/'+route,{method:body===undefined?'GET':'POST',headers:id?{'x-captain':id}:{'x-host-password':'test'},body:body===undefined?undefined:JSON.stringify(body)}),{HOST_PASSWORD:'test'},db);
 const b=await r.json();assert.equal(r.status,expectedStatus,JSON.stringify(b));return b;
};
const teams=Array.from({length:10},(_,i)=>({id:'captain'+i,budget:28}));
assert.equal(rows[0][6],'评价');
await call('setup',{rows:[rows[0],...rows.slice(1).reverse()],teams});
await call('start',{});
let previousOrder=null;
for(let round=1;round<=42;round++) {
 const s=await call('state',undefined,'captain1');
 assert.deepEqual(s.previousRound,previousOrder);
 const order=JSON.parse(data).order;
 previousOrder={number:round,order:order.map(id=>'队伍 '+(teams.findIndex(t=>t.id===id)+1))};
 assert.equal(s.current.group,round<=26?'钻石大师组':'普通组');
 assert.equal(s.expected,round<=4?10:9);
 assert.equal(s.teams[0].roster.length,Math.min(round-1,4));
 assert.equal(s.teams[0].id,'队伍 1');
 assert.equal(s.reserves.length,4);
 await Promise.all(teams.slice(round<=4?0:1).map(({id})=>call('bid',{round,price:round<=4&&id==='captain0'?7:null},id)));
}
const firstMakeup=await call('state',undefined,'captain1');
assert.deepEqual(firstMakeup.previousRound,previousOrder);
assert.equal(firstMakeup.round,43);
assert.equal(firstMakeup.count-firstMakeup.regularCount,38);
assert.equal(firstMakeup.current.id,firstMakeup.results.find(r=>r.winner===null).player.id);
for(let round=43;round<=80;round++) {
 await Promise.all(teams.slice(1).map(({id})=>call('bid',{round,price:round===43&&id==='captain1'?3:null},id)));
}
const done=await call('state');
assert.deepEqual(done.results.slice(0,4).map(r=>r.balanceAfter),[21,14,7,0]);
assert.equal(done.phase,'done');
assert.equal(done.results.filter(r=>r.method==='makeup' && r.winner!==null).length,1);
assert.equal(done.results.filter(r=>r.method==='random').length,35);
assert(done.teams.every(t=>t.roster.length===4));
assert.equal(done.teams[1].balance,25);
assert.equal(done.reserves.length,6);
assert.equal(new Set([...done.teams.flatMap(t=>t.roster),...done.reserves.map(p=>p.id)]).size,46);

// Ten registered captains in a new formal room; no practice handler or bots.
data=null;
revision=0;
await call('setup',{rows,teams:teams.map(t=>({...t,budget:15}))});
await call('start',{});
for (const [index,price] of [5,3,6,1].entries()) {
 const round=index+1;
 const before=await call('state',undefined,'captain0');
 assert.equal(before.maxBid,[7,7,6,1][index]);
 if (round===3) {
  const error=await call('bid',{round,price:7},'captain0',400);
  assert.match(error.error,/预留 1 元/);
  assert.deepEqual(await call('state',undefined,'captain0'),before);
 }
 await Promise.all(teams.map(t=>call('bid',{round,price:t.id==='captain0'?price:null},t.id)));
 const after=await call('state',undefined,'captain0');
 assert.equal(after.team.balance,[10,7,1,0][index]);
 assert.equal(after.team.roster.length,round);
}
console.log('Formal room: third bid of 7 rejected, 6 accepted, fourth member purchased for 1.');

const ruleRows=[['选手ID','主选位置','次选位置','次选位置2','段位','参赛宣言','评价','推荐费用','不能同队选手'],
 ...Array.from({length:42},(_,i)=>['P'+i,'中','上','','钻石','','',4,i===1?'P0;P2':i===3?'P0':''])];
const mixed=teams.map((t,i)=>({...t,budget:i===0?17:15}));
const newRoom=()=>{
 const room={phase:'setup',index:0,results:[]};
 change(room,'setup',{teams:mixed,rows:ruleRows});
 change(room,'start',{});
 // These price/compatibility cases exercise a prescribed set of players.
 room.players.sort((a,b)=>Number(a.id.slice(1))-Number(b.id.slice(1)));
 return room;
};
const settle=(room,prices)=>{
 const round=room.index+1;
 for(const id of room.order.slice()) change(room,'bid',{round,price:prices[id]??null},id);
};
for(const [otherPrice,expected] of [[7,'captain1'],[3,'captain1'],[null,null]]) {
 const room=newRoom();
 settle(room,{captain0:7});
 room.order.sort((a,b)=>a.localeCompare(b));
 settle(room,{captain0:7,captain1:otherPrice});
 assert.equal(room.results.at(-1).winner,expected);
 assert.equal(room.results.at(-1).price,otherPrice);
 assert.equal(room.teams[0].balance,10);
 if(expected) {
  settle(room,{captain1:4});
  assert.equal(room.results.at(-1).winner,null);
 }
 while(room.phase==='live') settle(room,{});
 for(const t of room.teams) {
  assert.equal(t.roster.length,4);
  for(const id of t.roster) assert(!room.players.find(p=>p.id===id).avoid?.some(x=>t.roster.includes(x)));
 }
}
const budgetRoom=newRoom();
for(const prices of [{captain0:5},{captain1:5},{captain0:4},{captain1:4}]) settle(budgetRoom,prices);
// captain1's second purchase must be on a compatible player (P3 only conflicts with P0).
assert.deepEqual(budgetRoom.teams.slice(0,2).map(t=>[t.balance,t.roster.length]),[[8,2],[6,2]]);
assert.throws(()=>change(budgetRoom,'bid',{round:5,price:6},'captain1'),/预留/);
change(budgetRoom,'bid',{round:5,price:5},'captain1');
change(budgetRoom,'bid',{round:5,price:7},'captain0');
console.log('Exclusions: tied/lower eligible bids, no eligible bid, reverse order, random fill; 17/15 budgets verified.');

for (const scenario of ['all-pass','fill-in-makeup','fill-in-regular']) {
 const state={phase:'setup',index:0,results:[]};
 change(state,'setup',{teams,rows});
 change(state,'start',{});
 while (state.phase==='live') {
  const round=state.index+1;
  assert(round<=84);
  const winner=scenario==='fill-in-regular'||(scenario==='fill-in-makeup'&&round>42) ? state.order[0] : null;
  for (const id of state.order.slice()) change(state,'bid',{round,price:id===winner?1:null},id);
 }
 assert(state.teams.every(t=>t.roster.length===4));
 assert.equal(state.previousRound.number,{'all-pass':84,'fill-in-makeup':82,'fill-in-regular':40}[scenario]);
 assert.equal(state.results.filter(r=>r.method==='random').length,scenario==='all-pass'?40:0);
 assert.equal(state.reserves.length,6);
 assert.equal(new Set([...state.teams.flatMap(t=>t.roster),...state.reserves.map(p=>p.id)]).size,46);
 console.log(scenario,state.previousRound.number,'rounds, 40 distinct members, 6 reserves');
}
