export const headers = ['选手ID','推荐主位置','推荐次位置','段位','评价'];
const fail = message => { throw new Error(message); };
const validText = x => typeof x === 'string' && x.trim() !== '';
const initial = {phase:'setup', players:[], teams:[], results:[], bids:[], order:[], index:0};

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function openRound(s) {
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
        const slots = shuffle(s.teams.flatMap(team=>Array(4-team.roster.length).fill(team)));
        shuffle(remaining);
        for (const team of slots) {
          const player = remaining.pop();
          if (!player) break;
          team.roster.push(player.id);
          s.results.push({player,winner:team.id,price:0,method:'random'});
        }
      }
      s.reserves = [...(s.reserves ?? []),...remaining];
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

export function change(s, action, body, teamId) {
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
    const ids = new Set();
    s.reserves = [];
    s.players = rows.slice(1).flatMap((row,i) => {
      if (!Array.isArray(row)) fail('第 ' + (i+2) + ' 行格式无效。');
      if (row.every(x => x == null || String(x).trim() === '')) return [];
      const field = j => String(row[j] ?? '').trim();
      const id = field(0), main = field(1), secondary = field(2);
      const rankInput = field(newFormat ? 4 : 3);
      const rank = rankInput === '星耀' ? '大师' : rankInput;
      const review = String(row[newFormat ? 6 : 4] ?? '');
      if (!id || ids.has(id)) fail('第 ' + (i+2) + ' 行选手 ID 缺失或重复。');
      ids.add(id);
      const extra = row.slice(newFormat ? 7 : 5).map((x,j) => {
        const col = j + (newFormat ? 7 : 5);
        return {label:String(header[col] || '第 ' + (col+1) + ' 列'),value:col === feeColumn ? '' : String(x ?? '')};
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
      return [{...player,group:upper ? '钻石及以上' : '钻石以下'}];
    }).sort((a,b) => Number(a.group === '钻石以下') - Number(b.group === '钻石以下'));
    if (!s.players.length) fail('Excel 中至少需要一名选手。');
    return;
  }
  if (action === 'start') {
    if (s.phase !== 'setup' || !s.players.length) fail('请先保存名单和预算。');
    if (s.players.length < 4*s.teams.length) fail('十支队伍需要至少 40 名参拍选手，单列替补不计入。');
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
  s.bids.push({id:teamId,price});
  if (s.bids.length !== s.order.length) return;
  const winner = s.order.map(id => s.bids.find(b => b.id === id)).filter(b => b.price !== null).sort((a,b) => b.price-a.price)[0];
  const player = s.players[s.index];
  if (winner) {
    const team = s.teams.find(t => t.id === winner.id);
    team.balance -= winner.price;
    team.roster.push(player.id);
  }
  s.results.push({player,winner:winner?.id ?? null,price:winner?.price ?? null,method:s.regularCount == null ? 'auction' : 'makeup'});
  s.previousRound = {number:s.index+1, order:s.order.slice()};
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

export function handler(ui, workbook, moduleSource) {
  return async (req, env, db) => {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/draft/')) url.pathname = url.pathname.slice(6);
    else if (url.pathname.startsWith('/s8/')) url.pathname = url.pathname.slice(3);
    if (req.method === 'GET' && url.pathname === '/practice-roster') {
      const roster = await db.practiceRoster();
      const headers = {'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'};
      return roster ? new Response(roster.rows_json,{headers}) : Response.json({error:'服务器尚未导入练习名单。'},{status:503,headers});
    }
    if (req.method === 'GET' && url.pathname === '/') return new Response(ui,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'}});
    if (req.method === 'GET' && url.pathname === '/workbook.js') return new Response(workbook,{headers:{'Content-Type':'text/javascript; charset=utf-8'}});
    if (req.method === 'GET' && url.pathname === '/practice.js' && moduleSource) return new Response(moduleSource,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache'}});
    if (!['/state','/setup','/start','/bid'].includes(url.pathname)) return new Response(null,{status:404});
    const reply = (data,status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
    const admin = Boolean(env.HOST_PASSWORD) && req.headers.get('x-host-password') === env.HOST_PASSWORD;
    const captain = req.headers.get('x-captain');
    const id = captain ? decodeURIComponent(captain) : '';
    const action = url.pathname.slice(1);
    if ((action === 'state' ? 'GET' : 'POST') !== req.method) return reply({error:'请求方法无效。'},405);
    const body = req.method === 'POST' ? await req.json().catch(() => null) : null;
    if (req.method === 'POST' && (!body || typeof body !== 'object')) return reply({error:'请求无效。'},400);
    for (let attempt = 0; attempt < 20; attempt++) {
      const {revision, data} = await db.load();
      const s = data ? JSON.parse(data) : structuredClone(initial);
      const team = s.teams.find(t => t.id === id);
      if (!admin && !team) return reply({error:'队长 ID 或主持人密码无效。'},403);
      if (action === 'state') {
        const label = key => '队伍 ' + (s.teams.findIndex(t => t.id === key) + 1);
        const teams = admin ? s.teams : s.teams.map(t => ({id:label(t.id),roster:t.roster}));
        const visibleId = admin ? key => key : label;
        // Walk purchases backwards from today's balance to recover the balance after each sale.
        const balances = new Map(s.teams.map(t => [t.id,t.balance]));
        const results = s.results.map(r => ({...r}));
        for (let i = results.length-1; i >= 0; i--) {
          const r = results[i];
          if (r.winner === null) continue;
          r.balanceAfter = balances.get(r.winner);
          balances.set(r.winner,r.balanceAfter + r.price);
          r.winner = visibleId(r.winner);
        }
        const previous = s.previousRound;
        return reply({
        admin, phase:s.phase, count:s.players.length, round:s.index+1,
        regularCount:s.regularCount ?? s.players.length,
        finalReserves:!!s.finalReserves,
        maxBid:team ? bidLimit(team.balance,team.roster.length) : null,
        previousRound:previous ? {number:previous.number, order:previous.order.map(visibleId)} : null,
        current:s.phase === 'live' ? s.players[s.index] : null,
        teams, team, teamLabel:team ? label(team.id) : null, results, reserves:s.reserves ?? [],
        submitted:s.bids.some(b => b.id === id), received:s.bids.length, expected:s.order.length
        });
      }
      if (action !== 'bid' && !admin) return reply({error:'仅主持人可操作。'},403);
      try { change(s,action,body,id); }
      catch (error) { return reply({error:error.message},400); }
      if (await db.save(revision,JSON.stringify(s))) return reply({ok:true});
    }
    return reply({error:'提交繁忙，请重试。'},409);
  };
}
