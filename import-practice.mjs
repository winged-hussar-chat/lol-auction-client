import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import XLSX from 'xlsx';
import {change,headers} from './core.mjs';

const file = process.argv[2];
if (!file) throw new Error('请指定练习名单 Excel 路径。');
const book = XLSX.read(readFileSync(file));
const sheet = book.Sheets[book.SheetNames[0]];
const source = XLSX.utils.sheet_to_json(sheet,{header:1,raw:false,defval:null});
const header = source[0] ?? [];
const width = headers.every((name,i)=>header[i] === name) ? 5 : 7;
const feeIndex = header.indexOf('推荐费用',width);
const avoidIndex = header.indexOf('不能同队选手',width);
// Publish only the auction fields, even if the workbook contains administrative columns.
const rows = source.map(row=>{
  const cells = Array.from({length:width},(_,i)=>row[i] ?? null);
  if (feeIndex >= 0) cells.push(row[feeIndex] ?? null);
  if (avoidIndex >= 0) cells.push(row[avoidIndex] ?? null);
  return cells;
});
const teams = Array.from({length:10},(_,i)=>({id:String(i+1),budget:15}));
const check = {phase:'setup'};
change(check,'setup',{teams,rows});
const db = new DatabaseSync(new URL('./auction.sqlite',import.meta.url));
try {
  db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  db.prepare('INSERT INTO practice_roster(id,rows_json) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET rows_json=excluded.rows_json').run(JSON.stringify(rows));
  console.log(`已保存练习名单：${check.players.length} 名参拍，${check.reserves.length} 名替补。`);
} finally {
  db.close();
}
