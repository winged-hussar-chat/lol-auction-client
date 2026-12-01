import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import XLSX from 'xlsx';
import {handler} from '../core.mjs';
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
 assert.equal(s.current.group,round<=26?'钻石及以上':'钻石以下');
 assert.equal(s.expected,round<=4?10:9);
 assert.equal(s.teams[0].roster.length,Math.min(round-1,4));
 assert.equal(s.teams[0].id,'队伍 1');
 assert.equal(s.reserves.length,4);
 await Promise.all(teams.slice(round<=4?0:1).map(({id})=>call('bid',{round,price:round<=4&&id==='captain0'?7:null},id)));
}
const done=await call('state');
assert.deepEqual((await call('state',undefined,'captain1')).previousRound,previousOrder);
assert.deepEqual(done.results.slice(0,4).map(r=>r.balanceAfter),[21,14,7,0]);
assert.equal(done.phase,'done');
assert.equal(done.results.filter(r=>r.winner===null).length+done.reserves.length,42);
console.log('42 auction rounds, 26 upper, 16 lower, 4 imported reserves, 38 unsold; roster and budget enforced');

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
