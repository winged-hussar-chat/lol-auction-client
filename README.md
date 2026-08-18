# LoL Auction Client

面向 6–8 名队长的《英雄联盟》多人在线选人系统。项目以仓库根目录的
`requirements.txt` 作为 V1.0 唯一规则基线。

当前正式版本：`1.0.0`。更新内容见 [`CHANGELOG.md`](CHANGELOG.md)。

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

默认使用内存存储，服务器停止后房间会消失。设置 `DATABASE_URL` 后自动使用
PostgreSQL，并创建 `game_rooms` 表。

管理员可在主持人控制台查看最近的比赛操作记录，包括加入、导入、开始、报价、
PASS、自由补员、暂停、恢复、撤销、掉线和重连。记录随房间快照持久化，且不包含
任何管理员或队长令牌。

## Excel 选手名单

第一行为列名，支持以下中文列：

| 必填 | 列名 |
| --- | --- |
| 是 | 选手ID |
| 是 | 主位置 |
| 是 | 次位置1 |
| 否 | 次位置2 |
| 否 | 次位置3 |

位置只能填写 `MID`、`JUG`、`ADC`、`SUP`。文件格式为 `.xlsx`，最大 5 MB。
导入错误会显示对应 Excel 行号；位置供给不足只警告，总人数不足会阻止开赛。
`次位置2` 和 `次位置3` 可以留空，也可以填写 `null`；系统界面直接使用选手 ID 展示选手。

## 本地多人测试

运行 `pnpm dev` 后：

1. 普通浏览器窗口打开 `http://localhost:5173`，创建管理员房间。
2. 再打开 6 个独立标签页，分别以不同队长名称加入同一房间。
3. 管理员导入至少 24 名合法选手的 `.xlsx` 文件。
4. 点击“开始比赛”，按照界面高亮顺序进行报价或 PASS。
5. 测试暂停/恢复、关闭一个队长窗口后的自动暂停；重新打开页面后点击“恢复上次身份”返回原进度。

每个标签页使用独立的当前会话，因此可以在同一浏览器中模拟管理员和 6–8 名队长。
浏览器会在本机记住曾使用的身份；重新填写相同房间码和队长名时，也会自动恢复原身份而不是重复加入。

## Docker 部署验证

安装 Docker Desktop 后运行：

```powershell
docker compose up --build
```

客户端默认位于 `http://localhost:8080`。正式部署和未来 Windows 桌面客户端的说明见
[`docs/deployment.md`](docs/deployment.md)。

## Windows 桌面客户端

开发电脑需要先安装 Tauri 官方要求的 Rust、Microsoft C++ Build Tools 和 WebView2。
普通队长电脑不需要安装这些开发工具，只需要运行最终安装包。

本地桌面测试时，先启动游戏服务器：

```powershell
pnpm server:dev
```

另开一个终端启动桌面开发窗口：

```powershell
pnpm desktop:dev
```

生成 Windows 客户端和 NSIS 安装包：

```powershell
pnpm desktop:build
```

家庭服务器已经启动时，也可以直接双击 `scripts/build-windows-client.cmd`。脚本会自动读取 Funnel 地址、检查公网健康状态，并把便于分发的安装包、SHA-256 和版本信息写入被 Git 忽略的 `release` 文件夹。

本地构建默认连接 `http://localhost:3001`。生成可分发版本前，必须将服务器地址换成
云端 HTTPS 地址：

```powershell
$env:VITE_SERVER_URL = "https://auction.example.com"
pnpm desktop:build
```

未签名安装包可能触发 Windows“未知发布者”警告。面向正式用户分发前应确定代码签名方案。

## 家庭服务器模式

低于 10 人的非商业比赛可以由管理员 Windows 电脑运行服务器，并通过 Tailscale Funnel 免费提供公网 HTTPS 地址。安装和启动步骤见 [家庭服务器说明](docs/home-server.md)。

发送安装包时请同时发送 [队长客户端使用说明](docs/captain-client.md) 和 `release/SHA256.txt`。
