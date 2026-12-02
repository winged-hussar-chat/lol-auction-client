import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
mkdirSync(new URL('./dist/server/',import.meta.url),{recursive:true});
writeFileSync(new URL('./dist/server/index.js',import.meta.url),read('./core.mjs')+
`\nconst handle = handler(${JSON.stringify(read('./ui.html'))},${JSON.stringify(read('./node_modules/xlsx/dist/xlsx.full.min.js'))},${JSON.stringify(read('./core.mjs'))});
export default {fetch(req,env) {
  const db = env.DB;
  return handle(req,env,{
    practiceRoster: () => db.prepare('SELECT rows_json FROM practice_roster WHERE id=1').first(),
    createPractice:(token,data,now)=>db.batch([db.prepare('DELETE FROM practices WHERE updated<?').bind(now-86400000),db.prepare('INSERT INTO practices VALUES(?,0,?,?)').bind(token,data,now)]),
    loadPractice:token=>db.prepare('SELECT revision,data FROM practices WHERE token=?').bind(token).first(),
    savePractice:async(rev,data,token)=>(await db.prepare('UPDATE practices SET revision=revision+1,data=?,updated=? WHERE token=? AND revision=?').bind(data,Date.now(),token,rev).run()).meta.changes===1,
    latestRoom: async () => (await db.prepare('SELECT code FROM rooms ORDER BY rowid DESC LIMIT 1').first())?.code ?? 'MAIN',
    unfinished: async () => (await db.prepare("SELECT code FROM rooms WHERE COALESCE(json_extract(data,'$.phase'),'setup')!='done' ORDER BY rowid DESC").all()).results,
    createRoom: async (code,data) => (await db.prepare('INSERT OR IGNORE INTO rooms VALUES(?,0,?)').bind(code,data).run()).meta.changes === 1,
    load: code => code==='MAIN' ? db.prepare('SELECT revision,data FROM auction WHERE id=1').first() : db.prepare('SELECT revision,data FROM rooms WHERE code=?').bind(code).first(),
    save: async (rev,data,code) => (code==='MAIN' ? await db.prepare('UPDATE auction SET revision=revision+1,data=? WHERE id=1 AND revision=?').bind(data,rev).run() : await db.prepare('UPDATE rooms SET revision=revision+1,data=? WHERE code=? AND revision=?').bind(data,code,rev).run()).meta.changes === 1
  });
}};\n`);
