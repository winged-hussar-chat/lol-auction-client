import { advanceGame, createInitialState, startGame, submitAuctionAction, type GameState, type Position } from "@lol-auction/game-core";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import { buildCandidateList, type CandidateProgress } from "./auction-view";
import "./styles.css";

const serverUrl = import.meta.env.VITE_SERVER_URL ?? "http://localhost:3001";
const socket = io(serverUrl);
const positions: Position[] = ["MID", "JUG", "ADC", "SUP"];

type Session = {
  code: string;
  token: string;
  role: "ADMIN" | "CAPTAIN";
  captainId?: string;
  displayName?: string;
  rememberedAt?: string;
};

type Ack<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
type Validation = {
  canStart: boolean;
  issues: Array<{
    severity: "ERROR" | "WARNING";
    code: string;
    message: string;
    sourceRow?: number;
  }>;
};
type AuditEvent = {
  id: string;
  occurredAt: string;
  type: string;
  actorRole: "ADMIN" | "CAPTAIN" | "SYSTEM";
  actorId?: string;
  stateVersion: number;
  details: Record<string, string | number | boolean | null>;
};

function App() {
  const [session, setSession] = useState<Session | undefined>(() => readSession());
  const [rememberedSessions, setRememberedSessions] = useState<Session[]>(() => readRememberedSessions());
  const [state, setState] = useState<GameState>();
  const [connected, setConnected] = useState(socket.connected);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      const saved = readSession();
      if (!saved) return;
      emitAck<{ session: Pick<Session, "role" | "captainId">; state: GameState }>(
        "session:resume",
        { code: saved.code, token: saved.token },
      )
        .then((result) => {
          const resumed = { ...saved, ...result.session };
          saveSession(resumed);
          setSession(resumed);
          setState(result.state);
        })
        .catch((caught) => setError(messageOf(caught)));
    };
    const onDisconnect = () => setConnected(false);
    const onState = (next: GameState) => setState(next);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("room:state", onState);
    if (socket.connected) onConnect();
    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("room:state", onState);
    };
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  if (!session) {
    return (
      <Entry
        connected={connected}
        busy={busy}
        error={error}
        rememberedSessions={rememberedSessions}
        run={run}
        onReady={(next, game) => {
          saveSession(next);
          setRememberedSessions(readRememberedSessions());
          setSession(next);
          setState(game);
        }}
        onForget={(forgotten) => {
          forgetRememberedSession(forgotten);
          setRememberedSessions(readRememberedSessions());
        }}
      />
    );
  }

  return (
    <Room
      session={session}
      state={state}
      connected={connected}
      busy={busy}
      error={error}
      run={run}
      onLeave={() => {
        sessionStorage.removeItem("lol-auction-session");
        setSession(undefined);
        setState(undefined);
      }}
    />
  );
}

function Entry(props: {
  connected: boolean;
  busy: boolean;
  error: string;
  rememberedSessions: Session[];
  run: (action: () => Promise<void>) => void;
  onReady: (session: Session, state: GameState) => void;
  onForget: (session: Session) => void;
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  return (
    <main className="entry-shell">
      <div className="brand-mark">LA</div>
      <p className="eyebrow">LOL AUCTION · V1</p>
      <h1>比赛选人客户端</h1>
      <p className="intro">多人在线、顺序竞价、位置约束、双资金池与动态顺位。</p>
      <div className="connection">
        <span className={props.connected ? "dot online" : "dot"} />
        {props.connected ? "服务器已连接" : "正在连接服务器"}
      </div>
      {props.error && <p className="error-banner">{props.error}</p>}
      {props.rememberedSessions.length > 0 && (
        <section className="panel recovery-panel">
          <div>
            <p className="eyebrow">RECONNECT</p>
            <h2>恢复上次身份</h2>
            <p>关闭页面后请从这里返回原比赛，不需要重新加入队长。</p>
          </div>
          <div className="recovery-list">
            {props.rememberedSessions.map((saved) => (
              <article key={`${saved.code}:${saved.token}`}>
                <div>
                  <strong>{saved.displayName ?? (saved.role === "ADMIN" ? "管理员" : "队长")}</strong>
                  <span>房间 {saved.code} · {saved.role === "ADMIN" ? "管理员" : "队长"}</span>
                </div>
                <button
                  disabled={!props.connected || props.busy}
                  onClick={() => props.run(() => resumeSavedSession(saved, props.onReady))}
                >
                  恢复身份
                </button>
                <button className="ghost" disabled={props.busy} onClick={() => props.onForget(saved)}>
                  移除记录
                </button>
              </article>
            ))}
          </div>
        </section>
      )}
      <section className="entry-grid">
        <article className="panel">
          <span className="panel-number">01</span>
          <h2>管理员</h2>
          <p>创建新房间并获得管理员控制权。</p>
          <button
            disabled={!props.connected || props.busy}
            onClick={() =>
              props.run(async () => {
                const result = await emitAck<{
                  code: string;
                  token: string;
                  state: GameState;
                }>("room:create", {});
                props.onReady(
                  { code: result.code, token: result.token, role: "ADMIN", displayName: "管理员" },
                  result.state,
                );
              })
            }
          >
            创建房间
          </button>
        </article>
        <article className="panel">
          <span className="panel-number">02</span>
          <h2>队长</h2>
          <label>
            房间码
            <input
              value={code}
              maxLength={6}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="ABC123"
            />
          </label>
          <label>
            队长名称
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="请输入名称"
            />
          </label>
          <button
            disabled={!props.connected || props.busy || code.length !== 6 || !name.trim()}
            onClick={() =>
              props.run(async () => {
                const saved = props.rememberedSessions.find(
                  (candidate) =>
                    candidate.role === "CAPTAIN" &&
                    candidate.code === code.trim().toUpperCase() &&
                    candidate.displayName === name.trim(),
                );
                if (saved) {
                  await resumeSavedSession(saved, props.onReady);
                  return;
                }
                const result = await emitAck<{
                  code: string;
                  token: string;
                  captainId: string;
                  state: GameState;
                }>("room:join", { code, name });
                props.onReady(
                  {
                    code: result.code,
                    token: result.token,
                    role: "CAPTAIN",
                    captainId: result.captainId,
                    displayName: name.trim(),
                  },
                  result.state,
                );
              })
            }
          >
            加入房间
          </button>
        </article>
      </section>
    </main>
  );
}

function Room(props: {
  session: Session;
  state?: GameState | undefined;
  connected: boolean;
  busy: boolean;
  error: string;
  run: (action: () => Promise<void>) => void;
  onLeave: () => void;
}) {
  const { session, state } = props;
  const [bid, setBid] = useState("0");
  const [freePosition, setFreePosition] = useState<Position>("MID");
  const [report, setReport] = useState<Validation>();
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditOpen, setAuditOpen] = useState(false);
  const [previewState, setPreviewState] = useState<GameState>();
  const displayedState = previewState ?? state;
  const myCaptain = session.captainId ? displayedState?.captains[session.captainId] : undefined;
  const round = displayedState?.auction?.round;
  const currentCaptainId = round?.captainOrder[round.nextCaptainIndex];
  const myTurn = session.role === "CAPTAIN" && currentCaptainId === session.captainId;
  const freeCaptainId = displayedState?.freePick?.captainOrder[displayedState.freePick.captainIndex];
  const myFreeTurn = session.role === "CAPTAIN" && freeCaptainId === session.captainId;
  const missingPositions = positions.filter((position) => !myCaptain?.roster[position]);

  useEffect(() => {
    if (missingPositions.length && !missingPositions.includes(freePosition)) {
      setFreePosition(missingPositions[0]!);
    }
  }, [myCaptain, freePosition, missingPositions]);

  if (!state || !displayedState) return <main className="loading">正在恢复房间状态…</main>;

  const command = (event: string, payload: Record<string, unknown> = {}) =>
    props.run(async () => {
      if (previewState && event === "auction:action") {
        const active = previewState.auction?.round;
        if (!active) return;
        const action = payload.type === "BID" ? { type: "BID" as const, amount: Number(payload.amount) } : { type: "PASS" as const };
        const result = submitAuctionAction(previewState, active.captainOrder[active.nextCaptainIndex]!, action);
        setPreviewState(result.result ? advanceGame(result.state, () => 0) : result.state);
        return;
      }
      await emitAck(event, { code: session.code, token: session.token, ...payload });
    });

  function startPreview() {
    if (session.role !== "ADMIN" || !state || Object.keys(state.players).length === 0) return;
    const captains = Array.from({ length: 6 }, (_, index) => ({ id: `preview-${index + 1}`, name: `预览队长${index + 1}` }));
    const base = createInitialState({ roomId: `${state.roomId}-preview`, players: Object.values(state.players), captains });
    setPreviewState(startGame(base, () => 0, { allowInsufficientPlayers: true }));
  }

  async function upload(file: File) {
    await props.run(async () => {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch(`${serverUrl}/api/rooms/${session.code}/players/import`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}` },
        body,
      });
      const result = (await response.json()) as
        | { validation: Validation; state: GameState }
        | { error: { message: string } };
      if (!response.ok || "error" in result) {
        throw new Error("error" in result ? result.error.message : "导入失败");
      }
      setReport(result.validation);
      socket.emit("client:state-seen", result.state.version);
    });
  }

  async function loadAudit() {
    await props.run(async () => {
      const response = await fetch(`${serverUrl}/api/rooms/${session.code}/audit?limit=200`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const result = (await response.json()) as
        | { events: AuditEvent[] }
        | { error: { message: string } };
      if (!response.ok || "error" in result) {
        throw new Error("error" in result ? result.error.message : "读取操作记录失败");
      }
      setAuditEvents(result.events);
      setAuditOpen(true);
    });
  }

  return (
    <main className="room-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">ROOM</p>
          <h1>{session.code}</h1>
        </div>
        <div className="top-actions">
          <span className="role-pill">
            {session.role === "ADMIN" ? "管理员" : myCaptain?.name ?? "队长"}
          </span>
          <span className={props.connected ? "connection compact connected" : "connection compact"}>
            {props.connected ? "服务器已连接" : "正在重新连接"}
          </span>
          <button className="ghost" onClick={props.onLeave}>返回登录页</button>
        </div>
      </header>

      {props.error && <p className="error-banner">{props.error}</p>}
      <section className="phase-strip">
        <span>当前阶段</span>
        <strong>{phaseLabel(state.phase)}</strong>
        <span>状态版本 {state.version}</span>
      </section>

      {session.role === "ADMIN" && (
        <section className="admin-bar panel">
          <div>
            <h2>主持人控制台</h2>
            <p>{state.captainIds.length} 名队长 · {Object.keys(state.players).length} 名选手{previewState ? " · 预览模式" : ""}</p>
          </div>
          <div className="admin-actions">
            {(state.phase === "LOBBY" || state.phase === "PLAYER_IMPORT") && (
              <label className="file-button">
                导入 Excel
                <input
                  type="file"
                  accept=".xlsx"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void upload(file);
                  }}
                />
              </label>
            )}
            {(state.phase === "LOBBY" || state.phase === "PLAYER_IMPORT") && (
              <button disabled={props.busy} onClick={() => command("game:start")}>开始比赛</button>
            )}
            {(state.phase === "LOBBY" || state.phase === "PLAYER_IMPORT") && Object.keys(state.players).length > 0 && !previewState && (
              <button className="ghost" disabled={props.busy} onClick={startPreview}>预览拍卖</button>
            )}
            {previewState && <button className="ghost" onClick={() => setPreviewState(undefined)}>退出预览</button>}
            {!['LOBBY', 'PLAYER_IMPORT', 'PAUSED', 'FINISHED'].includes(state.phase) && (
              <button onClick={() => command("admin:pause")}>暂停</button>
            )}
            {state.phase === "PAUSED" && (
              <button onClick={() => command("admin:resume")}>恢复</button>
            )}
            {state.canUndo && (
              <button className="danger" onClick={() => command("admin:undo")}>撤销最近成交</button>
            )}
            <button
              className="ghost"
              disabled={props.busy}
              onClick={() => auditOpen ? setAuditOpen(false) : void loadAudit()}
            >
              {auditOpen ? "关闭操作记录" : "查看操作记录"}
            </button>
          </div>
        </section>
      )}

      {session.role === "ADMIN" && auditOpen && (
        <AuditPanel
          events={auditEvents}
          state={displayedState}
          busy={props.busy}
          onRefresh={() => void loadAudit()}
        />
      )}

      {report && (
        <section className={report.canStart ? "report ok" : "report"}>
          <strong>{report.canStart ? "选手名单校验通过" : "选手名单存在问题"}</strong>
          {report.issues.map((issue, index) => (
            <p key={`${issue.code}-${index}`}>
              {issue.severity === "ERROR" ? "错误" : "警告"}
              {issue.sourceRow ? ` · 第 ${issue.sourceRow} 行` : ""}：{issue.message}
            </p>
          ))}
        </section>
      )}

      {round && (
        <AuctionPanel
          state={displayedState}
          myTurn={myTurn || Boolean(previewState)}
          bid={bid}
          setBid={setBid}
          command={command}
        />
      )}
      {state.phase === "FREE_PICK" && (
        <FreePickPanel
          state={state}
          myFreeTurn={myFreeTurn}
          freePosition={freePosition}
          setFreePosition={setFreePosition}
          missingPositions={missingPositions}
          command={command}
        />
      )}

      <section className="teams-section">
        <div className="section-title">
          <div><p className="eyebrow">TEAMS</p><h2>队伍状态</h2></div>
          <span>{state.captainIds.length}/8</span>
        </div>
        <div className="teams-grid">
          {state.captainIds.map((captainId) => {
            const captain = state.captains[captainId]!;
            return (
              <article className={captainId === session.captainId ? "team-card mine" : "team-card"} key={captainId}>
                <div className="team-heading">
                  <strong>{captain.name}</strong>
                  <span className={captain.connected ? "dot online" : "dot"} />
                </div>
                <div className="budgets">
                  <span>中野 ¥{captain.budgets.MID_JUG_POOL}</span>
                  <span>下辅 ¥{captain.budgets.ADC_SUP_POOL}</span>
                </div>
                <div className="roster">
                  {positions.map((position) => (
                    <div key={position}>
                      <span>{position}</span>
                      <strong>
                        {captain.roster[position]
                          ? state.players[captain.roster[position]!]?.id ?? "已选"
                          : "—"}
                      </strong>
                    </div>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}

function AuditPanel(props: {
  events: AuditEvent[];
  state: GameState;
  busy: boolean;
  onRefresh: () => void;
}) {
  return (
    <section className="panel audit-panel">
      <div className="audit-heading">
        <div><p className="eyebrow">AUDIT LOG</p><h2>比赛操作记录</h2></div>
        <button className="ghost" disabled={props.busy} onClick={props.onRefresh}>刷新</button>
      </div>
      {props.events.length === 0 ? (
        <p>暂无操作记录。</p>
      ) : (
        <div className="audit-list">
          {props.events.map((event) => (
            <article key={event.id}>
              <time>{new Date(event.occurredAt).toLocaleString("zh-CN", { hour12: false })}</time>
              <strong>{auditEventLabel(event)}</strong>
              <span>{auditActorLabel(event, props.state)} · 状态版本 {event.stateVersion}</span>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function auditActorLabel(event: AuditEvent, state: GameState): string {
  if (event.actorRole === "ADMIN") return "管理员";
  if (event.actorRole === "SYSTEM") return "系统";
  return event.actorId ? state.captains[event.actorId]?.name ?? "队长" : "队长";
}

function auditEventLabel(event: AuditEvent): string {
  const playerId = typeof event.details.playerId === "string" ? ` · ${event.details.playerId}` : "";
  const amount = typeof event.details.amount === "number" ? ` ¥${event.details.amount}` : "";
  const labels: Record<string, string> = {
    ROOM_CREATED: "创建房间",
    CAPTAIN_JOINED: "加入房间",
    PLAYERS_IMPORTED: `导入 ${event.details.playerCount ?? ""} 名选手`,
    GAME_STARTED: "开始比赛",
    AUCTION_ACTION: `${event.details.action === "BID" ? `报价${amount}` : "PASS"}${playerId}`,
    FREE_PICK: `自由补员${playerId} · ${event.details.position ?? ""}`,
    GAME_PAUSED: "管理员暂停比赛",
    GAME_RESUMED: "管理员恢复比赛",
    SALE_UNDONE: "撤销最近成交",
    CAPTAIN_DISCONNECTED: event.details.automaticPause ? "掉线并自动暂停" : "掉线",
    CAPTAIN_RECONNECTED: "重新连接",
  };
  return labels[event.type] ?? event.type;
}

function AuctionPanel(props: {
  state: GameState;
  myTurn: boolean;
  bid: string;
  setBid: (value: string) => void;
  command: (event: string, payload?: Record<string, unknown>) => void;
}) {
  const auction = props.state.auction!;
  const round = auction.round!;
  const player = props.state.players[round.playerId]!;
  const currentCaptain = props.state.captains[round.captainOrder[round.nextCaptainIndex]!]!;
  const candidates = buildCandidateList(auction, props.state.players);
  const candidateProgressLabel: Record<CandidateProgress, string> = {
    CURRENT: "正在竞拍",
    UPCOMING: "待竞拍",
    SOLD: "已成交",
    PASSED: "本阶段未成交",
  };
  return (
    <section className="auction-layout">
      <article className="player-focus panel">
        <p className="eyebrow">CURRENT PLAYER</p>
        <span className="position-tag">{auction.position}</span>
        <h2>{player.id}</h2>
        <p>主位置 {player.primaryPosition} · 次位置 {player.secondaryPositions.join(" / ")}</p>
        {(player.rank || player.declaration) && (
          <div className="player-details">
            {player.rank && <div><span>段位</span><strong>{player.rank}</strong></div>}
            {player.declaration && <div><span>竞选宣言</span><p>{player.declaration}</p></div>}
          </div>
        )}
        <div className="highest">
          <span>当前最高报价</span>
          <strong>{round.highestBid ? `¥${round.highestBid.amount}` : "暂无"}</strong>
        </div>
      </article>
      <article className="turn-panel panel">
        <p className="eyebrow">CURRENT TURN</p>
        <h2>{currentCaptain.name}</h2>
        <div className="turn-order">
          {round.captainOrder.map((id, index) => (
            <span
              className={index === round.nextCaptainIndex ? "active" : index < round.nextCaptainIndex ? "done" : ""}
              key={id}
            >
              {index + 1}. {props.state.captains[id]?.name}
            </span>
          ))}
        </div>
        {props.myTurn ? (
          <div className="bid-controls">
            <input type="number" min="0" step="1" value={props.bid} onChange={(event) => props.setBid(event.target.value)} />
            <button onClick={() => props.command("auction:action", { type: "BID", amount: Number(props.bid) })}>报价</button>
            <button className="ghost" onClick={() => props.command("auction:action", { type: "PASS" })}>PASS</button>
          </div>
        ) : <p className="waiting">等待当前队长操作…</p>}
      </article>
      <article className="candidate-panel panel">
        <div className="candidate-heading">
          <div>
            <p className="eyebrow">POSITION CANDIDATES</p>
            <h2>{auction.position} 候选名单</h2>
          </div>
          <span>当前第 {auction.cursor + 1} / {auction.candidateIds.length} 名</span>
        </div>
        <p className="candidate-note">本位置顺序已经固定并对所有队长公开。</p>
        <div className="candidate-list">
          {candidates.map((candidate) => (
            <div className={`candidate-item ${candidate.progress.toLowerCase()}`} key={candidate.playerId}>
              <span className="candidate-number">{candidate.order}</span>
              <strong>{candidate.playerId}</strong>
              <span className="candidate-progress">{candidateProgressLabel[candidate.progress]}</span>
            </div>
          ))}
        </div>
      </article>
    </section>
  );
}

function FreePickPanel(props: {
  state: GameState;
  myFreeTurn: boolean;
  freePosition: Position;
  setFreePosition: (position: Position) => void;
  missingPositions: Position[];
  command: (event: string, payload?: Record<string, unknown>) => void;
}) {
  const currentId = props.state.freePick!.captainOrder[props.state.freePick!.captainIndex]!;
  const available = Object.values(props.state.players).filter(({ status }) => status === "AVAILABLE");
  return (
    <section className="panel free-pick">
      <p className="eyebrow">FREE PICK</p>
      <h2>{props.state.captains[currentId]?.name} 连续补员</h2>
      {props.myFreeTurn && (
        <label>
          填入位置
          <select value={props.freePosition} onChange={(event) => props.setFreePosition(event.target.value as Position)}>
            {props.missingPositions.map((position) => <option key={position}>{position}</option>)}
          </select>
        </label>
      )}
      <div className="available-grid">
        {available.map((player) => (
          <button
            className="player-option"
            disabled={!props.myFreeTurn}
            key={player.id}
            onClick={() => props.command("free-pick:select", { playerId: player.id, position: props.freePosition })}
          >
            <strong>{player.id}</strong>
            <span>{player.primaryPosition} · {player.secondaryPositions.join("/")}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function emitAck<T>(event: string, payload: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.timeout(8000).emit(event, payload, (timeout: Error | null, response: Ack<T>) => {
      if (timeout) return reject(new Error("服务器响应超时"));
      if (!response?.ok) return reject(new Error(response?.error?.message ?? "操作失败"));
      resolve(response.data);
    });
  });
}

async function resumeSavedSession(
  saved: Session,
  onReady: (session: Session, state: GameState) => void,
): Promise<void> {
  const result = await emitAck<{
    session: Pick<Session, "role" | "captainId">;
    state: GameState;
  }>("session:resume", { code: saved.code, token: saved.token });
  onReady({ ...saved, ...result.session }, result.state);
}

function phaseLabel(phase: string): string {
  const labels: Record<string, string> = {
    LOBBY: "等待队长",
    PLAYER_IMPORT: "选手导入",
    FREE_PICK: "自由补员",
    FINISHED: "比赛完成",
    PAUSED: "比赛暂停",
  };
  return labels[phase] ?? phase.replace("MAIN_", "主位置 · ").replace("SECONDARY_", "次位置 · ");
}

function readSession(): Session | undefined {
  try {
    const value = sessionStorage.getItem("lol-auction-session");
    return value ? (JSON.parse(value) as Session) : undefined;
  } catch {
    return undefined;
  }
}

function saveSession(session: Session) {
  const remembered = { ...session, rememberedAt: new Date().toISOString() };
  sessionStorage.setItem("lol-auction-session", JSON.stringify(remembered));
  const others = readRememberedSessions().filter(
    (candidate) => candidate.code !== session.code || candidate.token !== session.token,
  );
  localStorage.setItem(
    "lol-auction-remembered-sessions",
    JSON.stringify([remembered, ...others].slice(0, 20)),
  );
}

function readRememberedSessions(): Session[] {
  try {
    const value = localStorage.getItem("lol-auction-remembered-sessions");
    if (!value) return [];
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isSession).sort((left, right) =>
      (right.rememberedAt ?? "").localeCompare(left.rememberedAt ?? ""));
  } catch {
    return [];
  }
}

function forgetRememberedSession(session: Session): void {
  const remaining = readRememberedSessions().filter(
    (candidate) => candidate.code !== session.code || candidate.token !== session.token,
  );
  localStorage.setItem("lol-auction-remembered-sessions", JSON.stringify(remaining));
}

function isSession(value: unknown): value is Session {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<Session>;
  return (
    typeof candidate.code === "string" &&
    typeof candidate.token === "string" &&
    (candidate.role === "ADMIN" || candidate.role === "CAPTAIN")
  );
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "发生未知错误";
}

createRoot(document.getElementById("root")!).render(
  <StrictMode><App /></StrictMode>,
);
