import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
mkdirSync(new URL('./dist/server/',import.meta.url),{recursive:true});
writeFileSync(new URL('./dist/server/index.js',import.meta.url),read('./core.mjs')+
`\nconst handle = handler(${JSON.stringify(read('./ui.html'))},${JSON.stringify(read('./node_modules/xlsx/dist/xlsx.full.min.js'))},${JSON.stringify(read('./core.mjs'))});
export default {fetch(req,env) {
  const db = env.DB;
  return handle(req,env,{
    practiceRoster: () => db.prepare('SELECT rows_json FROM practice_roster WHERE id=1').first(),
    load: () => db.prepare('SELECT revision,data FROM auction WHERE id=1').first(),
    save: async (rev,data) => (await db.prepare('UPDATE auction SET revision=revision+1,data=? WHERE id=1 AND revision=?').bind(data,rev).run()).meta.changes === 1
  });
}};\n`);
