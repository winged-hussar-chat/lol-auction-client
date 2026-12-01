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
const serve=core.handler('','');
const nodes=new Map();
for(const id of ['practiceSetup','hostLogin','captainLogin','logout','view','shell','login','role','message','bid','pass','setup','excel']) nodes.set(id,{});
nodes.set('practiceStart',{disabled:true});
nodes.set('practiceStatus',{});
const context=vm.createContext({XLSX,core,Request,URL,setTimeout,clearTimeout,location:{href:'https://example.test/s8/'},setInterval:()=>{},document:{
 getElementById:id=>nodes.get(id)??null,querySelectorAll:()=>[]
},fetch:path=>{
 assert.equal(path,'./practice-roster');
 return serve(new Request('http://test/s8/practice-roster'),{},{practiceRoster:()=>rosterRecord});
}});
const js=fs.readFileSync('ui.html','utf8').split('<script>')[1].split('</script>')[0].replace("import('./practice.js')","Promise.resolve(core)");
vm.runInContext(js,context);
const run=code=>vm.runInContext(code,context);
run("render({admin:true,phase:'setup',teams:[]})");
const budgetInputs=()=>nodes.get('view').innerHTML.match(/<input name="budget"[^>]*>/g);
assert.equal(budgetInputs().length,10);
assert(budgetInputs().every(input=>input.includes('value="15"')&&!/readonly|disabled/.test(input)));
run("render({admin:true,phase:'setup',teams:[{id:'a',balance:0},{id:'b',balance:23}]})");
assert.match(budgetInputs()[0],/value="0"/);
assert.match(budgetInputs()[1],/value="23"/);
await nodes.get('practiceSetup').onsubmit({preventDefault(){}});
assert.equal(nodes.get('practiceStatus').textContent,'服务器尚未导入练习名单。');
rosterRecord={rows_json:JSON.stringify(rows)};
await nodes.get('practiceSetup').onsubmit({preventDefault(){}});
assert.equal(nodes.get('role').textContent,'人机练习');
const practiceHost=await run("practice.call('state',undefined,{'x-host-password':'practice-host'})");
assert.equal(practiceHost.teams.length,10);
assert(practiceHost.teams.every(team=>team.balance===15));
let s=await run("api('state')");
assert.equal(s.teams.length,10);
assert.equal(s.current.recommendedFee,6);
for (const [value,expected] of [['可填写任意评价','可填写任意评价'],['','暂无评价'],[0,'0']]) {
 context.preview = {...s,current:{...s.current,review:value,extra:[{label:'参赛宣言',value:'上场吧'}]}};
 run('render(preview)');
 assert(nodes.get('view').innerHTML.includes('<span>参赛宣言</span><p>上场吧</p></div><div><span>评价</span><p>'+expected+'</p>'));
}
let count=0;
while(s.phase==='live'&&count++<84){
 await run("api('bid',{round:JSON.parse(screen).round,price:null}).then(()=>practice.playBots(JSON.parse(screen).round)).then(()=>api('state')).then(render)");
 s=await run("api('state')");
 const hostState=await run("practice.call('state',undefined,{'x-host-password':'practice-host'})");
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
// Reproduce the human captain's 5 + 3 + 7 bids, with uncontested sales.
await nodes.get('practiceSetup').onsubmit({preventDefault(){}});
for (const [index,price] of [5,3,6,1].entries()) {
 const round=index+1;
 if (round===3) {
  const before=await run("api('state')");
  assert.equal(before.team.balance,7);
  assert.equal(before.maxBid,6);
  assert.match(nodes.get('view').innerHTML,/id="price"[^>]+max="6"/);
  await assert.rejects(run("api('bid',{round:3,price:7})"),/预留 1 元/);
  assert.deepEqual(await run("api('state')"),before);
 }
 await run(`api('bid',{round:${round},price:${price}})`);
 for (let bot=1;bot<=9;bot++) {
  await run(`practice.call('bid',{round:${round},price:null},{'x-captain':encodeURIComponent('人机 ${bot}')})`);
 }
 const after=await run("api('state').then(s=>{render(s);return s})");
 assert.equal(after.team.roster.length,round);
 assert.equal(after.team.balance,[10,7,1,0][index]);
}
console.log('Practice UI: full 42-round simulation isolated; nine bots; fee weighting and caps passed');
