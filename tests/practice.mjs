import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import XLSX from 'xlsx';
import * as core from '../core.mjs';
const file=fs.readFileSync('fixtures/auction-test.xlsx');
const book=XLSX.read(file);
const sheet=book.Sheets[book.SheetNames[0]];
assert.equal(sheet.H1.v,'推荐费用');
sheet.H3={t:'n',v:6};
sheet['!ref']='A1:H60';
const rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:false,defval:null});
let rosterRecord;
const games=new Map();
const db={
 practiceRoster:()=>rosterRecord,
 createPractice:(token,data)=>games.set(token,{data,revision:0}),
 loadPractice:token=>games.get(token),
 savePractice:(revision,data,token)=>{
  if(games.get(token)?.revision!==revision)return false;
  games.set(token,{revision:revision+1,data});return true;
 }
};
const serve=core.handler('','');
const nodes=new Map();
for(const id of ['practiceSetup','hostLogin','captainLogin','logout','view','shell','login','role','message','bid','pass','setup','excel']) nodes.set(id,{});
nodes.set('practiceStart',{disabled:true});
nodes.set('practiceStatus',{});
const context=vm.createContext({XLSX,core,Request,URL,setTimeout,clearTimeout,location:{href:'https://example.test/s8/'},setInterval:()=>{},document:{
 getElementById:id=>nodes.get(id)??null,querySelectorAll:()=>[]
},fetch:(path,options)=>serve(new Request(new URL(path,'http://test/s8/'),options),{},db)});
const js=fs.readFileSync('ui.html','utf8').split('<script>')[1].split('</script>')[0].replace("import('./practice.js')","Promise.resolve(core)");
vm.runInContext(js,context);
const run=code=>vm.runInContext(code,context);
run("render({admin:true,phase:'setup',teams:[{id:'懒羊羊',balance:17}]})");
assert(nodes.get('view').innerHTML.includes('懒羊羊'));
assert(nodes.get('view').innerHTML.includes('17 费'));
assert(!nodes.get('view').innerHTML.includes('name="budget"'));
await nodes.get('practiceSetup').onsubmit({preventDefault(){}});
assert.equal(nodes.get('practiceStatus').textContent,'服务器尚未导入练习名单。');
rosterRecord={rows_json:JSON.stringify(rows)};
await nodes.get('practiceSetup').onsubmit({preventDefault(){}});
assert.equal(nodes.get('role').textContent,'人机练习');
const snapshot=()=>JSON.parse(games.get(run("auth['x-practice']")).data);
assert.equal(snapshot().teams.length,10);
assert(snapshot().teams.every(team=>team.balance===15));
let s=await run("api('state')");
assert.equal(s.teams.length,10);
assert.equal(snapshot().players.find(p=>p.id===sheet.A3.v).recommendedFee,6);
for (const [value,expected] of [['可填写任意评价','可填写任意评价'],['','暂无评价'],[0,'0']]) {
 context.preview = {...s,current:{...s.current,review:value,extra:[{label:'参赛宣言',value:'上场吧'}]}};
 run('render(preview)');
 assert(nodes.get('view').innerHTML.includes('<span>参赛宣言</span><p>上场吧</p></div><div><span>评价</span><p>'+expected+'</p>'));
}
let count=0;
while(s.phase==='live'&&count++<84){
 await run("api('bid',{round:JSON.parse(screen).round,price:null}).then(()=>api('state')).then(render)");
 s=await run("api('state')");
 const hostState=snapshot();
 for (const team of hostState.teams) assert(team.balance >= 4 - team.roster.length);
}
assert.equal(s.phase,'done');
assert(s.results.some(r=>r.winner!==null));
assert(s.teams.every(t=>t.roster.length===4));
assert.equal(s.reserves.length,6);
assert.match(nodes.get('view').innerHTML,/随机补员/);
assert.match(nodes.get('view').innerHTML,/轮同价优先顺序/);
assert.match(nodes.get('view').innerHTML,/<\/strong><small title="成交金额" aria-label="成交金额 (\d+)">\1<\/small>/);
assert(!nodes.get('view').innerHTML.includes('成交后余额'));
const highBid = (balance,prices)=>core.botBid({recommendedFee:7},balance,prices,()=>0.99);
assert.equal(highBid(15,[]),7);
assert.equal(highBid(8,[7]),6);
assert.equal(highBid(2,[7,6]),1);
assert.equal(highBid(1,[7,6,1]),1);
assert.equal(highBid(0,[7,6,1,1]),null);
assert.equal(highBid(2,[]),null);
assert.equal(core.botBid({recommendedFee:1},0,[],()=>0),null);
assert.equal(core.botBid({recommendedFee:4},7,[1,1],()=>0.9),6);
// No raw roster endpoint; only the server sees the restriction graph.
assert.equal((await serve(new Request('http://test/s8/practice-roster'),{},db)).status,404);
const pairs=[['A','B'],['B',''],...Array.from({length:40},(_,i)=>['p'+i,''])];
const restricted=[['选手ID','主选位置','次选位置','次选位置2','段位','参赛宣言','评价','推荐费用','不能同队选手'],
 ...pairs.map(([id,avoid])=>[id,'中','上','','钻石','','',1,avoid])];
restricted.splice(3,0,[]);
rosterRecord={rows_json:JSON.stringify(restricted)};
await nodes.get('practiceSetup').onsubmit({preventDefault(){}});
for(const [round,price] of [[1,7],[2,6]]) {
 const state=await run("api('state')");
 assert(!JSON.stringify(state).includes('"avoid"'));
 assert(!nodes.get('view').innerHTML.includes('不能同队'));
 await run(`api('bid',{round:${round},price:${price}}).then(render)`);
}
const after=await run("api('state')");
assert.equal(after.results[0].winner,after.teamLabel);
assert.notEqual(after.results[1].winner,after.teamLabel);
assert(after.results[1].price>0 && after.results[1].price<6);
assert(!JSON.stringify(after).includes('"avoid"'));
console.log('Practice: roster private; invisible conflict correctly falls through to cheaper bot.');
