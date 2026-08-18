import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { RuleError } from "@lol-auction/game-core";
import Fastify from "fastify";
import { Server as SocketServer, type Socket } from "socket.io";
import { z } from "zod";
import { ExcelImportError, readPlayerDrafts } from "./import/player-import.js";
import { PostgresRoomRepository } from "./rooms/postgres-repository.js";
import { RoomCommandQueue } from "./rooms/room-command-queue.js";
import { InMemoryRoomRepository, type RoomRepository } from "./rooms/repository.js";
import { RoomService } from "./rooms/room-service.js";
import { SessionConnectionTracker } from "./sessions/connection-tracker.js";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "0.0.0.0";
const webOrigins = (process.env.WEB_ORIGIN ??
  "http://localhost:5173,http://tauri.localhost,tauri://localhost")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const repository = await createRepository();
const rooms = new RoomService(repository);
const roomCommands = new RoomCommandQueue();
const app = Fastify({ logger: true });
await app.register(cors, { origin: webOrigins });
await app.register(multipart, {
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

const io = new SocketServer(app.server, { cors: { origin: webOrigins } });
const activeSessions = new SessionConnectionTracker();

app.get("/health/live", async () => ({
  status: "ok",
  uptimeSeconds: Math.floor(process.uptime()),
  persistence: process.env.DATABASE_URL ? "postgres" : "memory",
}));

app.get("/health/ready", async (_request, reply) => {
  try {
    await repository.healthCheck();
    return { status: "ready" };
  } catch (error) {
    app.log.error({ error }, "Readiness check failed");
    return reply.code(503).send({ status: "not_ready" });
  }
});

// Kept for compatibility with existing local checks and bookmarks.
app.get("/health", async () => ({
  status: "ok",
  persistence: process.env.DATABASE_URL ? "postgres" : "memory",
}));

app.get<{ Params: { code: string } }>("/api/rooms/:code/state", async (request, reply) => {
  try {
    const token = bearerToken(request.headers.authorization);
    return await roomCommands.run(request.params.code, async () => {
      await rooms.authenticate(request.params.code, token);
      return rooms.getPublicState(request.params.code);
    });
  } catch (error) {
    return sendHttpError(reply, error);
  }
});

app.get<{ Params: { code: string }; Querystring: { limit?: string } }>(
  "/api/rooms/:code/audit",
  async (request, reply) => {
    try {
      const token = bearerToken(request.headers.authorization);
      const requestedLimit = Number(request.query.limit ?? 200);
      const limit = Number.isFinite(requestedLimit) ? requestedLimit : 200;
      return {
        events: await roomCommands.run(request.params.code, () =>
          rooms.getAuditLog(request.params.code, token, limit)),
      };
    } catch (error) {
      return sendHttpError(reply, error);
    }
  },
);

app.post<{ Params: { code: string } }>(
  "/api/rooms/:code/players/import",
  async (request, reply) => {
    try {
      const token = bearerToken(request.headers.authorization);
      const file = await request.file();
      if (!file) throw new ExcelImportError("请选择一个 Excel 文件");
      const drafts = await readPlayerDrafts(await file.toBuffer());
      const result = await roomCommands.run(request.params.code, () =>
        rooms.importPlayerDrafts(request.params.code, token, drafts));
      if (result.validation.canStart) {
        io.to(request.params.code.toUpperCase()).emit("room:state", result.state);
      }
      return result;
    } catch (error) {
      return sendHttpError(reply, error);
    }
  },
);

const codeSchema = z.string().trim().length(6).transform((value) => value.toUpperCase());
const tokenSchema = z.string().uuid();
const positionSchema = z.enum(["MID", "JUG", "ADC", "SUP"]);

io.on("connection", (socket) => {
  socket.emit("server:ready", { connectedAt: new Date().toISOString() });

  handle(socket, "room:create", z.object({}), async () => {
    const result = await rooms.createRoom();
    bindSession(socket, result.code, result.token);
    return result;
  });

  handle(
    socket,
    "room:join",
    z.object({ code: codeSchema, name: z.string().trim().min(1).max(40) }),
    async ({ code, name }) => {
      const result = await roomCommands.run(code, () => rooms.joinRoom(code, name));
      bindSession(socket, result.code, result.token);
      io.to(result.code).emit("room:state", result.state);
      return result;
    },
  );

  handle(
    socket,
    "session:resume",
    z.object({ code: codeSchema, token: tokenSchema }),
    async ({ code, token }) => {
      const result = await roomCommands.run(code, () => rooms.resumeSession(code, token));
      bindSession(socket, code, token);
      io.to(code).emit("room:state", result.state);
      return result;
    },
  );

  handle(
    socket,
    "game:start",
    z.object({ code: codeSchema, token: tokenSchema }),
    async ({ code, token }) => roomCommands.run(code, async () =>
      broadcast(code, await rooms.start(code, token))),
  );

  handle(
    socket,
    "auction:action",
    z.discriminatedUnion("type", [
      z.object({ code: codeSchema, token: tokenSchema, type: z.literal("PASS") }),
      z.object({
        code: codeSchema,
        token: tokenSchema,
        type: z.literal("BID"),
        amount: z.number().int().min(0),
      }),
    ]),
    async (payload) => {
      const action = payload.type === "PASS"
        ? { type: "PASS" as const }
        : { type: "BID" as const, amount: payload.amount };
      return roomCommands.run(payload.code, async () =>
        broadcast(payload.code, await rooms.submitAuction(payload.code, payload.token, action)));
    },
  );

  handle(
    socket,
    "free-pick:select",
    z.object({
      code: codeSchema,
      token: tokenSchema,
      playerId: z.string().min(1),
      position: positionSchema,
    }),
    async ({ code, token, playerId, position }) => roomCommands.run(code, async () =>
      broadcast(code, await rooms.freePick(code, token, playerId, position))),
  );

  for (const [event, action] of [
    ["admin:pause", (code: string, token: string) => rooms.pause(code, token)],
    ["admin:resume", (code: string, token: string) => rooms.resume(code, token)],
    ["admin:undo", (code: string, token: string) => rooms.undo(code, token)],
  ] as const) {
    handle(
      socket,
      event,
      z.object({ code: codeSchema, token: tokenSchema }),
      async ({ code, token }) => roomCommands.run(code, async () =>
        broadcast(code, await action(code, token))),
    );
  }

  socket.on("disconnect", async () => {
    const session = socket.data.session as { code: string; token: string } | undefined;
    if (!session || releaseSession(session.code, session.token, socket.id) > 0) return;
    try {
      await roomCommands.run(session.code, async () =>
        broadcast(session.code, await rooms.disconnectSession(session.code, session.token)));
    } catch (error) {
      app.log.warn({ error }, "Failed to persist disconnected session");
    }
  });
});

let shutdownStarted = false;

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void shutdown(signal);
  });
}

await app.listen({ port, host });

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shutdownStarted) return;
  shutdownStarted = true;
  app.log.info({ signal }, "Graceful shutdown started");

  const forceExitTimer = setTimeout(() => {
    app.log.error("Graceful shutdown timed out");
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  try {
    io.disconnectSockets(true);
    await app.close();
    await repository.close();
    clearTimeout(forceExitTimer);
    process.exit(0);
  } catch (error) {
    app.log.error({ error }, "Graceful shutdown failed");
    process.exit(1);
  }
}

async function createRepository(): Promise<RoomRepository> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return new InMemoryRoomRepository();
  const repository = new PostgresRoomRepository(connectionString);
  await repository.initialize();
  return repository;
}

function handle<T>(
  socket: Socket,
  event: string,
  schema: z.ZodType<T>,
  action: (payload: T) => Promise<unknown>,
): void {
  socket.on(event, async (rawPayload: unknown, acknowledge?: (result: unknown) => void) => {
    try {
      const payload = schema.parse(rawPayload ?? {});
      acknowledge?.({ ok: true, data: await action(payload) });
    } catch (error) {
      acknowledge?.({ ok: false, error: errorPayload(error) });
    }
  });
}

function broadcast(code: string, state: unknown): unknown {
  io.to(code).emit("room:state", state);
  return state;
}

function bindSession(socket: Socket, code: string, token: string): void {
  socket.join(code);
  socket.data.session = { code, token };
  const key = `${code}:${token}`;
  const previousKey = socket.data.sessionKey as string | undefined;
  if (previousKey && previousKey !== key) {
    activeSessions.release(previousKey, socket.id);
  }
  socket.data.sessionKey = key;
  activeSessions.bind(key, socket.id);
}

function releaseSession(code: string, token: string, socketId: string): number {
  const key = `${code}:${token}`;
  return activeSessions.release(key, socketId);
}

function bearerToken(authorization: string | undefined): string {
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]) throw new RuleError("UNAUTHORIZED", "缺少 Bearer 房间令牌");
  return match[1];
}

function errorPayload(error: unknown): { code: string; message: string } {
  if (error instanceof RuleError) return { code: error.code, message: error.message };
  if (error instanceof ExcelImportError) return { code: "INVALID_EXCEL", message: error.message };
  if (error instanceof z.ZodError) {
    return { code: "INVALID_INPUT", message: error.issues[0]?.message ?? "输入不合法" };
  }
  app.log.error(error);
  return { code: "INTERNAL_ERROR", message: "服务器内部错误" };
}

function sendHttpError(
  reply: { code(statusCode: number): { send(payload: unknown): unknown } },
  error: unknown,
) {
  const payload = errorPayload(error);
  const status = ["UNAUTHORIZED", "ADMIN_REQUIRED", "CAPTAIN_REQUIRED"].includes(payload.code)
    ? 401
    : payload.code === "ROOM_NOT_FOUND"
      ? 404
      : 400;
  return reply.code(status).send({ ok: false, error: payload });
}
