import cors from "@fastify/cors";
import Fastify from "fastify";
import { Server as SocketServer } from "socket.io";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "0.0.0.0";
const webOrigin = process.env.WEB_ORIGIN ?? "http://localhost:5173";

const app = Fastify({ logger: true });
await app.register(cors, { origin: webOrigin });

app.get("/health", async () => ({ status: "ok" }));

const io = new SocketServer(app.server, {
  cors: { origin: webOrigin },
});

io.on("connection", (socket) => {
  socket.emit("server:ready", { connectedAt: new Date().toISOString() });
});

await app.listen({ port, host });
