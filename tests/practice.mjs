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
const bytes=XLSX.write(book,{type:'buffer',bookType:'xlsx'});
const nodes=new Map();
for(const id of ['practiceSetup','practiceFile','hostLogin','captainLogin','logout','view','shell','login','role','message','bid','pass','setup','excel']) nodes.set(id,{});
const context=vm.createContext({XLSX,core,Request,URL,location:{href:'https://example.test/s8/'},setInterval:()=>{},document:{
 getElementById:id=>nodes.get(id)??null,querySelectorAll:()=>[]
},fetch:()=>assert.fail('Practice must not hit the formal server')});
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
nodes.get('practiceFile').files=[];
await nodes.get('practiceSetup').onsubmit({preventDefault(){}});
assert.equal(nodes.get('message').textContent,'请先选择名单文件。');
nodes.get('practiceFile').files=[{size:bytes.length,arrayBuffer:async()=>new Uint8Array(bytes)}];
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
while(s.phase==='live'&&count++<42){
 await run("api('bid',{round:JSON.parse(screen).round,price:null}).then(()=>practice.playBots(JSON.parse(screen).round)).then(()=>api('state')).then(render)");
 s=await run("api('state')");
}
assert.equal(s.phase,'done');
assert(s.results.some(r=>r.winner!==null));
assert.equal(s.results.length,42);
assert.match(nodes.get('view').innerHTML,/第 42 轮同价优先顺序/);
assert.match(nodes.get('view').innerHTML,/<\/strong><small title="成交金额" aria-label="成交金额 (\d+)">\1<\/small>/);
assert(!nodes.get('view').innerHTML.includes('成交后余额'));
assert.equal(core.botBid({recommendedFee:7},2,[],()=>0),2);
assert.equal(core.botBid({recommendedFee:1},0,[],()=>0),null);
assert.equal(core.botBid({recommendedFee:4},7,[1,1],()=>0.9),6);
console.log('Practice UI: full 42-round simulation isolated; nine bots; fee weighting and caps passed');
