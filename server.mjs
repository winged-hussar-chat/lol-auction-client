import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {handler} from './core.mjs';
if (!process.env.HOST_PASSWORD) throw new Error('请先设置 HOST_PASSWORD 环境变量。');
const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
const db = new DatabaseSync(new URL('./auction.sqlite',import.meta.url));
db.exec(read('./schema.sql'));
const handle = handler(read('./ui.html'),read('./node_modules/xlsx/dist/xlsx.full.min.js'),read('./core.mjs'));
createServer(async (incoming,outgoing) => {
  try {
    const args = {method:incoming.method,headers:incoming.headers};
    if (incoming.method==='POST') Object.assign(args,{body:Readable.toWeb(incoming),duplex:'half'});
    const response = await handle(new Request('http://localhost'+incoming.url,args),process.env,{
      load:()=>db.prepare('SELECT revision,data FROM auction WHERE id=1').get(),
      save:(rev,data)=>db.prepare('UPDATE auction SET revision=revision+1,data=? WHERE id=1 AND revision=?').run(data,rev).changes===1
    });
    outgoing.writeHead(response.status,Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    outgoing.writeHead(500,{'Content-Type':'application/json; charset=utf-8'});
    outgoing.end(JSON.stringify({error:'服务器暂时无法处理请求。'}));
  }
}).listen(Number(process.env.PORT || 8080),'0.0.0.0',()=>console.log('http://localhost:'+(process.env.PORT || 8080)));
