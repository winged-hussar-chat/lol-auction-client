# LoL Auction Client

面向 6–8 名队长的《英雄联盟》多人在线选人系统。项目以仓库根目录的
`requirements.txt` 作为 V1.0 唯一规则基线。

## 技术栈

- React + TypeScript：队长端与管理员端界面
- Fastify + Socket.IO：服务端 API 与实时通信
- PostgreSQL：房间、快照与审计数据持久化
- 共享 TypeScript 包：领域模型、协议和纯函数规则引擎
- Vitest：规则单元测试

## 目录

```text
apps/
  server/       权威游戏服务器
  web/          Web 客户端
packages/
  game-core/    与 UI/网络无关的规则状态机
docs/
  architecture.md
```

## 本地开发

需要 Node.js 22+ 和 pnpm 11.19+。

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm dev
```

服务器默认监听 `http://localhost:3001`，Web 客户端默认监听
`http://localhost:5173`。
