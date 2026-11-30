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
for(const id of ['practiceSetup','practiceFile','practiceId','practiceBudget','hostLogin','captainLogin','logout','view','shell','login','role','message','bid','pass']) nodes.set(id,{});
nodes.get('practiceFile').files=[{size:bytes.length,arrayBuffer:async()=>new Uint8Array(bytes)}];
nodes.get('practiceId').value='练习队长';
nodes.get('practiceBudget').value='28';
const context=vm.createContext({XLSX,core,Request,URL,location:{href:'https://example.test/draft/'},setInterval:()=>{},document:{
 getElementById:id=>nodes.get(id)??null,querySelectorAll:()=>[]
},fetch:()=>assert.fail('Practice must not hit the formal server')});
const js=fs.readFileSync('ui.html','utf8').split('<script>')[1].split('</script>')[0].replace("import('./practice.js')","Promise.resolve(core)");
vm.runInContext(js,context);
await nodes.get('practiceSetup').onsubmit({preventDefault(){}});
assert.equal(nodes.get('role').textContent,'人机练习');
const run=code=>vm.runInContext(code,context);
let s=await run("api('state')");
assert.equal(s.teams.length,10);
assert.equal(s.current.recommendedFee,6);
let count=0;
while(s.phase==='live'&&count++<42){
 await run("api('bid',{round:JSON.parse(screen).round,price:null}).then(()=>practice.playBots(JSON.parse(screen).round)).then(()=>api('state')).then(render)");
 s=await run("api('state')");
}
assert.equal(s.phase,'done');
assert(s.results.some(r=>r.winner!==null));
assert.equal(s.results.length,42);
assert.equal(core.botBid({recommendedFee:7},2,[],()=>0),2);
assert.equal(core.botBid({recommendedFee:1},0,[],()=>0),null);
assert.equal(core.botBid({recommendedFee:4},7,[1,1],()=>0.9),6);
console.log('Practice UI: full 42-round simulation isolated; nine bots; fee weighting and caps passed');
