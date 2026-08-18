# 部署与桌面客户端路线

## 当前部署形态

当前版本由三个长期运行的服务组成：

- `web`：管理员与队长使用的界面。
- `server`：房间、权限、比赛状态和实时同步的唯一权威来源。
- `postgres`：房间快照和操作审计记录的持久化存储。

本地验证部署需要安装 Docker Desktop，然后在项目根目录运行：

```powershell
docker compose up --build
```

默认访问地址：

- 客户端：`http://localhost:8080`
- 服务器健康检查：`http://localhost:3001/health`

首次正式部署前必须修改 `POSTGRES_PASSWORD`，并根据域名设置：

```dotenv
PUBLIC_WEB_ORIGIN=https://auction.example.com
PUBLIC_SERVER_URL=https://api.auction.example.com
POSTGRES_PASSWORD=使用强随机密码
```

数据库存放在 Docker 命名卷 `lol_auction_data` 中。重新构建或重启容器不会删除该卷；禁止在比赛期间执行 `docker compose down -v`。

## 故障恢复检查

正式比赛前应完成一次以下演练：

1. 创建房间、加入队长并开始比赛。
2. 完成至少一轮报价。
3. 重启 `server` 容器。
4. 重新打开客户端并确认房间阶段、顺序、报价、队伍和预算保持一致。
5. 管理员打开“比赛操作记录”，确认重连前后的事件可查看。

## Windows 桌面客户端路线

项目已经使用 Tauri 2 将现有 Web 界面包装为 Windows 客户端。桌面客户端只负责展示和操作，继续连接同一个云端 `server`；不会把比赛判定逻辑复制到本机。

预期交付包括：

- 管理员与队长共用的 Windows 安装包或便携版程序。
- 启动后直接显示“创建比赛 / 加入比赛”。
- 内置服务器地址，普通用户不需要配置端口或数据库。
- 自动重连并恢复本机保存的房间身份。

### 本地测试构建

先运行 `pnpm server:dev`，再运行 `pnpm desktop:dev`。发布构建使用：

```powershell
pnpm desktop:build
```

默认服务器地址是 `http://localhost:3001`，仅适合当前电脑测试。正式打包时通过
`VITE_SERVER_URL` 传入云端 HTTPS API 地址。服务器 `WEB_ORIGIN` 必须包含
`http://tauri.localhost` 和 `tauri://localhost`。

### 发布前仍需决定

- 云端服务器与域名。
- HTTPS 与 WebSocket 安全连接。
- Windows 代码签名证书。
- 自动更新服务及签名密钥。
- 是否同时提供安装包与便携版程序。
