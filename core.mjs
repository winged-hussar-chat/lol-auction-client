export const headers = ['选手ID','推荐主位置','推荐次位置','段位','评价'];
const fail = message => { throw new Error(message); };
const validText = x => typeof x === 'string' && x.trim() !== '';
const initial = {phase:'setup', players:[], teams:[], results:[], bids:[], order:[], index:0};

const formalCaptains = ['otto','波旁','咕咕嘎嘎','leaper','懒羊羊','秋天','蓝泽','元方','魅魔','长门']
  .map(id=>({id,budget:id==='懒羊羊'||id==='长门'?17:15}));
function formalTeams() {
  return formalCaptains.map(({id,budget})=>({id,balance:budget,roster:[]}));
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function compatible(player, roster) {
  return !player.avoid?.some(id => roster.includes(id));
}

function randomFill(teams, remaining) {
  const pool = shuffle(remaining.slice());
  const slots = teams.reduce((sum,t)=>sum+4-t.roster.length,0);
  const randomSlots = shuffle(teams.flatMap(t=>Array(4-t.roster.length).fill(t.id)));
  const sample = pool.slice(0,slots).map((player,i)=>({player,teamId:randomSlots[i]}));
  const sampleRosters = new Map(teams.map(t=>[t.id,t.roster.slice()]));
  if (sample.every(({player,teamId})=>{
    const roster=sampleRosters.get(teamId);
    if (!compatible(player,roster)) return false;
    roster.push(player.id);
    return true;
  })) return sample;
  const constrained = pool.filter(p=>p.avoid?.length);
  const free = pool.filter(p=>!p.avoid?.length);
  // Place restricted players first; ordinary players can fill any leftover slot.
  const rosters = shuffle(teams.map(team=>({id:team.id, members:team.roster.slice()})));
  const plan = [];
  function place(index, target) {
    if (plan.length===target || index===constrained.length) return plan.length+free.length>=target;
    if (plan.length+pool.length-index<target) return false;
    const player=constrained[index];
    const equivalent=new Set();
    for (const team of rosters) {
      if (team.members.length===4 || !compatible(player,team.members)) continue;
      // Equivalent rooms have the same capacity and block the same pending players.
      const key=JSON.stringify([team.members.length,...constrained.slice(index+1).filter(p=>!compatible(p,team.members)).map(p=>p.id)]);
      if (equivalent.has(key)) continue;
      equivalent.add(key);
      team.members.push(player.id);
      plan.push({player,teamId:team.id});
      if (place(index+1,target)) return true;
      plan.pop();
      team.members.pop();
    }
    return place(index+1,target);
  }
  let target=Math.min(slots,pool.length);
  while (!place(0,target)) target--;
  const vacancies=shuffle(rosters.flatMap(t=>Array(4-t.members.length).fill(t.id)));
  while (plan.length<target) plan.push({player:free.pop(),teamId:vacancies.pop()});
  return plan;
}

function openRound(s) {
  delete s.entryDeadline;
  delete s.hostEntry;
  s.bids = [];
  s.order = s.teams.filter(t => t.roster.length < 4).map(t => t.id);
  if (!s.order.length || s.index >= s.players.length) {
    const taken = new Set(s.teams.flatMap(t => t.roster));
    const remaining = s.players.slice(0,s.regularCount ?? s.players.length).filter(p=>!taken.has(p.id));
    if (s.order.length && remaining.length && s.regularCount == null) {
      s.regularCount = s.players.length;
      s.players = s.players.concat(remaining);
    } else {
      if (s.order.length) {
        for (const {player,teamId} of randomFill(s.teams,remaining)) {
          const team = s.teams.find(t=>t.id===teamId);
          team.roster.push(player.id);
          taken.add(player.id);
          s.results.push({player,winner:team.id,price:0,method:'random'});
        }
      }
      s.reserves = [...(s.reserves ?? []),...remaining.filter(p=>!taken.has(p.id))];
      s.finalReserves = true;
      s.order = [];
      s.phase = 'done';
      return;
    }
  }
  shuffle(s.order);
  s.phase = 'live';
}

function bidLimit(balance, members) {
  if (members >= 4) return 0;
  const reserve = 4 - members - 1;
  return Math.max(0, Math.min(7, balance - reserve));
}

export function change(s, action, body, teamId, byHost=false) {
  if (action === 'setup') {
    if (s.phase !== 'setup') fail('比赛已经开始。');
    const {teams, rows} = body;
    if (!Array.isArray(teams) || teams.length !== 10 || teams.some(t => !t || !validText(t.id) || !Number.isSafeInteger(t.budget) || t.budget < 0)) fail('请填写十位队长的 ID 和非负整数预算。');
    s.teams = teams.map(t => ({id:t.id.trim(), balance:t.budget, roster:[]}));
    if (new Set(s.teams.map(t => t.id)).size !== 10) fail('队长 ID 必须唯一。');
    const revised = ['选手ID','主选位置','次选位置','次选位置2','段位','参赛宣言','评价'];
    const header = rows?.[0];
    const matches = columns => Array.isArray(header) && columns.every((name,i) => header[i] === name);
    const newFormat = matches(revised);
    if (!Array.isArray(rows) || rows.length < 2 || !(newFormat || matches(headers))) fail('Excel 表头与竞拍导入模板不符。');
    const feeColumn = header.indexOf('推荐费用', newFormat ? 7 : 5);
    const avoidColumn = header.indexOf('不能同队选手');
    const pairs = [];
    const ids = new Set();
    let playerCount=0, splitAfter=null;
    s.reserves = [];
    s.players = rows.slice(1).flatMap((row,i) => {
      if (!Array.isArray(row)) fail('第 ' + (i+2) + ' 行格式无效。');
      if (row.every(x => x == null || String(x).trim() === '')) {
        if (playerCount && splitAfter===null) splitAfter=playerCount;
        return [];
      }
      const field = j => String(row[j] ?? '').trim();
      const id = field(0), main = field(1), secondary = field(2);
      const rankInput = field(newFormat ? 4 : 3);
      const rank = rankInput === '星耀' ? '大师' : rankInput;
      const review = String(row[newFormat ? 6 : 4] ?? '');
      if (!id || ids.has(id)) fail('第 ' + (i+2) + ' 行选手 ID 缺失或重复。');
      ids.add(id);
      if (avoidColumn>=0) {
        for (const other of field(avoidColumn).split(/[;；]/).map(x=>x.trim()).filter(Boolean)) {
          pairs.push({id,other,row:i+2});
        }
      }
      const extra = row.slice(newFormat ? 7 : 5).map((x,j) => {
        const col = j + (newFormat ? 7 : 5);
        return {label:String(header[col] || '第 ' + (col+1) + ' 列'),value:col === feeColumn || col === avoidColumn ? '' : String(x ?? '')};
      });
      if (newFormat) extra.unshift({label:'次选位置2',value:field(3)},{label:'参赛宣言',value:String(row[5] ?? '')});
      const player = {id,main,secondary,rank,review,extra:extra.filter(x => x.value !== '')};
      if (newFormat && !rank && field(5).startsWith('替补')) {
        s.reserves.push(player);
        return [];
      }
      const recommendedFee = feeColumn < 0 || !field(feeColumn) ? null : Number(field(feeColumn));
      if (recommendedFee !== null && (!Number.isInteger(recommendedFee) || recommendedFee < 1 || recommendedFee > 7)) {
        fail('第 ' + (i+2) + ' 行推荐费用必须是 1 至 7 的整数，或留空。');
      }
      player.recommendedFee = recommendedFee;
      if (!main || !secondary || (!newFormat && !review.trim())) fail('第 ' + (i+2) + ' 行位置或必填评价缺失。');
      const upper = /^(钻石|钻[1-4一二三四]|大师|超凡大师|傲世宗师|宗师|最强王者|王者)/.test(rank);
      const lower = /^(坚韧黑铁|黑铁|英勇黄铜|黄铜|不屈白银|白银|荣耀黄金|黄金|华贵铂金|铂金|白金|流光翡翠|翡翠)/.test(rank);
      if (!upper && !lower) fail('第 ' + (i+2) + ' 行段位无法分组：' + (rank || '空白'));
      playerCount++;
      return [{...player,group:upper ? '钻石大师组' : '普通组'}];
    });
    if (splitAfter!==null && splitAfter<s.players.length) {
      s.players.forEach((p,i)=>{p.group=i<splitAfter?'钻石大师组':'普通组';});
    }
    if (!s.players.length) fail('Excel 中至少需要一名选手。');
    const byId = new Map([...s.players,...s.reserves].map(p=>[p.id,p]));
    for (const {id,other,row} of pairs) {
      if (!byId.has(other) || other===id) fail(`第 ${row} 行不能同队选手「${other}」${other===id?'不能是选手本人':'未在选手 ID 列找到'}。`);
      for (const [a,b] of [[id,other],[other,id]]) {
        const avoid=byId.get(a).avoid ??= [];
        if (!avoid.includes(b)) avoid.push(b);
      }
    }
    return;
  }
  if (action === 'start') {
    if (s.phase !== 'setup' || !s.players.length) fail('请先保存名单和预算。');
    if (s.players.length < 4*s.teams.length) fail('十支队伍需要至少 40 名参拍选手，单列替补不计入。');
    // Older saved setup rooms used rank labels. Live rooms never rerun this draw.
    const upper=[], lower=[];
    for (const p of s.players) {
      const first=p.group==='钻石大师组' || p.group==='钻石及以上';
      p.group=first?'钻石大师组':'普通组';
      (first?upper:lower).push(p);
    }
    s.players=shuffle(upper).concat(shuffle(lower));
    openRound(s);
    return;
  }
  const team = s.teams.find(t => t.id === teamId);
  if (s.phase !== 'live' || body.round !== s.index + 1 || !team || team.roster.length >= 4) fail('该轮已结束或你已满员。');
  if (s.bids.some(b => b.id === teamId)) fail('本轮已经提交。');
  const price = body.price;
  if (price !== null && (!Number.isInteger(price) || price < 1 || price > 7 || price > team.balance)) fail('请输入 1 至 7 的整数，且不得超过余额。');
  const limit = bidLimit(team.balance,team.roster.length);
  if (price !== null && price > limit) {
    fail('每个后续空位需预留 1 元，本轮最多可出 ' + limit + ' 元。');
  }
  s.bids.push({id:teamId,price,byHost});
  if (s.bids.length !== s.order.length) return;
  const player = s.players[s.index];
  const winner = s.order.map(id => s.bids.find(b => b.id === id))
    .filter(b => b.price !== null && compatible(player,s.teams.find(t=>t.id===b.id).roster))
    .sort((a,b) => b.price-a.price)[0];
  if (winner) {
    const team = s.teams.find(t => t.id === winner.id);
    team.balance -= winner.price;
    team.roster.push(player.id);
  }
  s.results.push({player,winner:winner?.id ?? null,price:winner?.price ?? null,method:s.regularCount == null ? 'auction' : 'makeup'});
  s.previousRound = {number:s.index+1, order:s.order.slice(), byHost:s.bids.filter(b=>b.byHost).map(b=>b.id)};
  s.results.at(-1).byHost=s.previousRound.byHost;
  s.index++;
  openRound(s);
}

export function botBid(player, balance, previousPrices, random = Math.random) {
  const cap = bidLimit(balance,previousPrices.length);
  if (cap < 1) return null;
  const base = player.recommendedFee ?? 4;
  const average = previousPrices.length ? previousPrices.reduce((a,b) => a+b,0)/previousPrices.length : null;
  const candidates = [-2,-1,1,2].map(offset => Math.max(1,Math.min(cap,base+offset)));
  const weights = candidates.map(price => average === null ? 1 : 1 + (price-average)**2);
  let draw = random() * weights.reduce((a,b) => a+b,0);
  return candidates.find((price,i) => (draw -= weights[i]) < 0) ?? candidates.at(-1);
}

function publicPlayer({avoid,extra,...player}) {
  return {...player,extra:(extra ?? []).filter(field=>field.label!=='不能同队选手')};
}

function pendingCaptains(s) {
  const submitted=new Set(s.bids.map(b=>b.id));
  return s.teams.filter(t=>s.order.includes(t.id) && !submitted.has(t.id)).map(t=>t.id);
}

const foregroundTimeout=15000, backgroundTimeout=15000;
function pageOnline(p,now) {
  return now-p.seen < (p.background ? backgroundTimeout : foregroundTimeout);
}
function teamOnline(t,now) {
  if (now-(t.lastSeen ?? 0)<foregroundTimeout) return true;
  return t.pages?.some(p=>p.background && pageOnline(p,now)) ?? false;
}
function markOnline(team,page,now,background) {
  team.pages=(team.pages ?? []).filter(p=>p.id!==page && pageOnline(p,now));
  team.pages.push({id:page,seen:now,background});
  team.lastSeen=now;
}

function needsDecision(s,t) {
  return t.roster.length<4 && !s.bids.some(b=>b.id===t.id);
}

function startCountdown(s,now) {
  if (s.phase==='live' && !s.paused && !s.hostEntry && !s.entryDeadline && s.bids.length*2>=s.order.length) s.entryDeadline=now+15000;
}

function beginHostEntry(s) {
  s.hostEntry=true;
  s.paused=false;
  s.waitingForCaptains=false;
  delete s.entryDeadline;
}

export function advanceRoomClock(s,now) {
  if (s.phase!=='live' || s.paused || s.hostEntry) return false;
  const oldDeadline=s.submissionDeadline ?? s.bidExpiresAt ?? s.deadline;
  if (oldDeadline) {
    s.entryDeadline=oldDeadline;
    delete s.submissionDeadline;
    delete s.bidExpiresAt;
    delete s.deadline;
    return true;
  }
  if (s.entryDeadline) {
    if (now<s.entryDeadline) return false;
    beginHostEntry(s);
    return true;
  }
  if (s.teams.some(t=>needsDecision(s,t) && !teamOnline(t,now))) {
    s.paused=true;
    return true;
  }
  startCountdown(s,now);
  return Boolean(s.entryDeadline);
}

function view(s,team,id,admin,managed,room,offline=[]) {
  const label = key => '队伍 ' + (s.teams.findIndex(t => t.id === key) + 1);
  const visibleId = managed || admin ? key => key : label;
  const teams = s.teams.map(({id,roster,balance})=>({id:visibleId(id),roster,balance}));
  // Walk purchases backwards from today's balance to recover the balance after each sale.
  const balances = new Map(s.teams.map(t => [t.id,t.balance]));
  const results = s.results.map(r => ({...r,player:publicPlayer(r.player)}));
  for (let i = results.length-1; i >= 0; i--) {
    const r = results[i];
    if (r.winner === null) continue;
    r.balanceAfter = balances.get(r.winner);
    balances.set(r.winner,r.balanceAfter + r.price);
    r.winner = visibleId(r.winner);
  }
  const previous = s.previousRound;
  return {
  admin, phase:s.phase, count:s.players.length, round:s.index+1,
  room,waitingForCaptains:!!s.waitingForCaptains,paused:!!s.paused,offline:managed ? offline.map(t=>visibleId(t.id)) : [],
  ...(managed && s.phase==='live' ? {
    pendingCaptains:pendingCaptains(s),hostEntry:!!s.hostEntry,
    deadline:s.entryDeadline ?? null,
    ...(s.entryDeadline ? {serverTime:Date.now()} : {})
  } : {}),
  regularCount:s.regularCount ?? s.players.length,
  finalReserves:!!s.finalReserves,
  maxBid:team ? bidLimit(team.balance,team.roster.length) : null,
  previousRound:previous ? {number:previous.number, order:previous.order.map(visibleId),...(previous.byHost?.length?{byHost:previous.byHost.map(visibleId)}:{})} : null,
  current:s.phase === 'live' ? publicPlayer(s.players[s.index]) : null,
  upcoming:s.phase==='live' ? s.players.slice(s.index+1).filter(p=>p.group===s.players[s.index].group).map(p=>p.id) : [],
  teams, team:team && {id:team.id,roster:team.roster,balance:team.balance}, teamLabel:team ? visibleId(team.id) : null, results, reserves:(s.reserves ?? []).map(publicPlayer),
  submitted:s.bids.some(b => b.id === id), received:s.bids.length, expected:s.order.length
  };
}

function advancePractice(s,body) {
  const human=s.teams[0];
  change(s,'bid',body,human.id);
  if (s.phase!=='live' || s.index+1!==body.round) return;
  do {
    const player=s.players[s.index], round=s.index+1;
    for (const bot of s.teams.slice(1)) {
      if (bot.roster.length===4) continue;
      const prices=s.results.filter(r=>r.winner===bot.id).map(r=>r.price);
      change(s,'bid',{round,price:botBid(player,bot.balance,prices)},bot.id);
    }
  } while (s.phase==='live' && human.roster.length===4);
}
export function handler(ui, workbook, moduleSource) {
  return async (req, env, db) => {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/draft/')) url.pathname = url.pathname.slice(6);
    else if (url.pathname.startsWith('/s8/')) url.pathname = url.pathname.slice(3);
    else if (url.pathname.startsWith('/s8-rooms/')) url.pathname = url.pathname.slice('/s8-rooms'.length);
    const reply = (data,status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
    if (url.pathname==='/practice/start' && req.method==='POST') {
      const roster=await db.practiceRoster();
      if (!roster) return reply({error:'服务器尚未导入练习名单。'},503);
      const s=structuredClone(initial);
      const teams=Array.from({length:10},(_,i)=>({id:i?'人机 '+i:'练习队长',budget:15}));
      change(s,'setup',{teams,rows:JSON.parse(roster.rows_json)});
      change(s,'start',{});
      const token=crypto.randomUUID();
      await db.createPractice(token,JSON.stringify(s),Date.now());
      return reply({token,state:view(s,s.teams[0],teams[0].id,false,false)});
    }
    if (url.pathname==='/practice/state' || url.pathname==='/practice/bid') {
      const bid=url.pathname.endsWith('/bid');
      if(req.method!==(bid?'POST':'GET')) return reply({error:'请求方法无效。'},405);
      const token=req.headers.get('x-practice');
      const record=token && await db.loadPractice(token);
      if(!record) return reply({error:'练习已过期，请重新开始。'},404);
      const s=JSON.parse(record.data);
      if(bid) {
        try { advancePractice(s,await req.json()); }
        catch(error) { return reply({error:error.message},400); }
        if(!await db.savePractice(record.revision,JSON.stringify(s),token)) return reply({error:'轮次已更新，请重试。'},409);
      }
      return reply(view(s,s.teams[0],s.teams[0].id,false,false));
    }
    if (req.method === 'GET' && url.pathname === '/') return new Response(ui,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'}});
    if (req.method === 'GET' && url.pathname === '/workbook.js') return new Response(workbook,{headers:{'Content-Type':'text/javascript; charset=utf-8'}});
    if (req.method === 'GET' && url.pathname === '/practice.js' && moduleSource) return new Response(moduleSource,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache'}});
    if (!['/state','/setup','/start','/bid','/join','/leave','/host-entry','/proxy-bid','/new-room','/rooms','/resume'].includes(url.pathname)) return new Response(null,{status:404});
    const hostLogin = Boolean(env.HOST_PASSWORD) && req.headers.get('x-host-password') === env.HOST_PASSWORD;
    const captain = req.headers.get('x-captain');
    const loginId = captain ? decodeURIComponent(captain) : '';
    const action = url.pathname.slice(1);
    if ((action === 'state' ? 'GET' : 'POST') !== req.method) return reply({error:'请求方法无效。'},405);
    const body = req.method === 'POST' ? await req.json().catch(() => null) : null;
    if (req.method === 'POST' && (!body || typeof body !== 'object')) return reply({error:'请求无效。'},400);
    const managed = Boolean(db.createRoom);
    let room = req.headers.get('x-room')?.trim().toUpperCase();
    if (managed && !room) {
      if (action!=='join') return reply({error:'请刷新页面并重新进入房间。'},409);
      room = await db.latestRoom();
    }
    if (!managed && ['join','new-room','resume'].includes(action)) return reply({error:'仅正式房间提供此操作。'},400);
    for (let attempt = 0; attempt < 20; attempt++) {
      const record = await db.load(room);
      if (!record) return reply({error:'找不到该房间，请检查房间号。'},404);
      const {revision,data} = record;
      const s = JSON.parse(data ?? 'null') ?? structuredClone(initial);
      const token=req.headers.get('x-session');
      const session=token && s.sessions?.find(item=>item.token===token);
      const admin=hostLogin || Boolean(session?.host);
      if (managed && s.phase==='setup') s.teams=formalTeams();
      const id=session?.id ?? loginId;
      const team = s.teams.find(t => t.id === id);
      if (!admin && !team) return reply({error:'队长 ID 或主持人密码无效。'},403);
      if (managed && action!=='join' && !session) return reply({error:'请重新登录房间。'},403);
      const now=Date.now();
      const online=t=>teamOnline(t,now);
      const missing=()=>s.teams.filter(t=>needsDecision(s,t) && !online(t));
      const page=req.headers.get('x-page') || 'legacy';
      const background=req.headers.get('x-page-hidden')==='1';
      if (action==='leave') {
        if (!managed || !team || !session || !team.pages?.some(p=>p.id===page)) return reply({ok:true});
        team.pages=team.pages.filter(p=>p.id!==page && pageOnline(p,now));
        team.lastSeen=Math.max(0,...team.pages.map(p=>p.seen));
        if(s.phase==='live' && !s.hostEntry && !s.entryDeadline && needsDecision(s,team) && !online(team)) {
          s.paused=true;
        }
        if(await db.save(revision,JSON.stringify(s),room)) return reply({ok:true});
        continue;
      }
      if (managed && advanceRoomClock(s,now)) {
        await db.save(revision,JSON.stringify(s),room);
        continue;
      }
      if (action==='join') {
        if (!admin && s.phase==='setup') return reply({error:'请等主持人导入名单并开始拍卖后再进入。'},409);
        s.sessions ??= [];
        let entry=s.sessions.find(item=>item.host===admin && item.id===id);
        if (!entry) {
          entry={host:admin,id,token:crypto.randomUUID()};
          s.sessions.push(entry);
        }
        if (team) markOnline(team,page,now,background);
        if (s.waitingForCaptains && !missing().length) {
          s.paused=false;
          delete s.waitingForCaptains;
        }
        if (await db.save(revision,JSON.stringify(s),room)) return reply({room,token:entry.token});
        continue;
      }
      if (action==='new-room') {
        if (!admin) return reply({error:'仅主持人可建房。'},403);
        const code=crypto.randomUUID().slice(0,8).toUpperCase();
        const host={host:true,id:'',token:crypto.randomUUID()};
        if (await db.createRoom(code,JSON.stringify({...initial,teams:formalTeams(),sessions:[host]}))) return reply({room:code,token:host.token});
        continue;
      }
      if (action==='rooms') {
        if (!managed || !admin) return reply({error:'仅主持人可查看房间。'},403);
        const list=await db.unfinished();
        const main=await db.load('MAIN');
        if (JSON.parse(main.data)?.phase!=='done') list.push({code:'MAIN'});
        return reply({rooms:list.map(item=>item.code)});
      }
      const lastPage=team?.pages?.find(p=>p.id===page);
      if (managed && team && action==='state' && (lastPage?.background!==background || now-(lastPage?.seen ?? 0)>=3000)) {
        markOnline(team,page,now,background);
        if (!await db.save(revision,JSON.stringify(s),room)) continue;
      }
      if (action === 'state') {
        return reply(view(s,team,id,admin,managed,room,managed ? missing() : []));
      }
      if (action !== 'bid' && !admin) return reply({error:'仅主持人可操作。'},403);
      if (action==='bid' && s.paused) return reply({error:'房间已暂停，本轮报价已保留，请等待主持人继续。'},409);

      if (action==='host-entry') {
        if (s.phase!=='live' || !s.paused || !missing().length || body.round!==s.index+1) return reply({error:'当前轮次不能手动开启代录。'},409);
        beginHostEntry(s);
      } else if (action==='resume') {
        if (s.phase!=='live' || !s.paused || missing().length) return reply({error:'请等所有队长上线后再继续。'},409);
        s.paused=false;
        startCountdown(s,now);
      } else try {
        if (action==='proxy-bid') {
          if (!s.hostEntry) return reply({error:'当前未进入主持人代录阶段。'},409);
          change(s,'bid',body,body.captain,true);
        } else change(s,action,managed && action==='setup' ? {teams:formalCaptains,rows:body.rows} : body,id);
        if (managed && action==='setup') s.sessions=s.sessions.filter(item=>item.host);
        if (managed && action==='start') {
          s.paused=missing().length>0;
          s.waitingForCaptains=s.paused;
        }
      }
      catch (error) { return reply({error:error.message},400); }
      if (await db.save(revision,JSON.stringify(s),room)) return reply({ok:true});
    }
    return reply({error:'提交繁忙，请重试。'},409);
  };
}
