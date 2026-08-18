# 部署、备份与桌面客户端发布

当前低于 10 人的首选零成本方案是 Windows 家庭服务器 + Tailscale Funnel，参见 [家庭服务器说明](home-server.md)。本文件后续的云端部署方案保留作为备用和迁移路线。

## 架构

正式版本由四个容器组成：

- `caddy`：唯一暴露到公网的入口，自动申请和续期 HTTPS 证书，并转发 WebSocket。
- `web`：管理员与队长的网页备用入口。
- `server`：房间、权限、比赛状态和实时同步的唯一权威来源。
- `postgres`：房间快照和操作记录的持久化存储。

桌面客户端和网页端连接同一个云端 `server`。数据库、`server` 和 `web` 均不直接暴露公网端口。

## 本地验证

安装 Docker Desktop 后，在项目根目录运行：

```powershell
docker compose up --build
```

默认地址：

- 客户端：`http://localhost:8080`
- 存活检查：`http://localhost:3001/health/live`
- 数据库就绪检查：`http://localhost:3001/health/ready`

## 云端首次部署

准备一台安装了 Docker Engine 与 Compose 插件的 Linux 云服务器，以及一个解析到该服务器公网 IP 的域名，例如：

- `auction.example.com`：网页、桌面客户端 API 和实时连接共用的地址。

云服务器防火墙必须允许 TCP 80、TCP 443 和 UDP 443。然后在项目根目录执行：

```bash
cp deploy/.env.production.example deploy/.env.production
# 编辑 deploy/.env.production，替换所有 example 值
docker compose --env-file deploy/.env.production -f deploy/docker-compose.production.yml up -d --build
docker compose --env-file deploy/.env.production -f deploy/docker-compose.production.yml ps
```

`POSTGRES_PASSWORD` 请使用至少 32 位的随机英文字母和数字，不要保留示例密码。真实的 `deploy/.env.production` 已被 Git 忽略，禁止提交到仓库。

上线后验证：

```text
https://auction.example.com
https://auction.example.com/health/live
https://auction.example.com/health/ready
```

两个健康检查都应返回成功状态。Caddy 会依据域名自动申请并续期证书，因此域名必须已经正确解析，且 80/443 端口能从公网访问。

## 日常更新

更新前先备份数据库，再重新构建容器：

```bash
sh scripts/backup-database.sh
git pull
docker compose --env-file deploy/.env.production -f deploy/docker-compose.production.yml up -d --build
```

查看运行状态和服务端日志：

```powershell
docker compose --env-file deploy/.env.production -f deploy/docker-compose.production.yml ps
docker compose --env-file deploy/.env.production -f deploy/docker-compose.production.yml logs --tail 200 server caddy
```

不要运行 `docker compose down -v`，它会删除数据库和 HTTPS 证书卷。

## 数据库备份与恢复

备份文件默认写入不受 Git 管理的 `backups` 文件夹：

云端 Linux：

```bash
sh scripts/backup-database.sh
```

本地 Windows PowerShell：

```powershell
./scripts/backup-database.ps1
```

恢复会清理并替换当前数据库内容，必须明确传入确认开关，并应只在维护窗口执行：

云端 Linux：

```bash
docker compose --env-file deploy/.env.production -f deploy/docker-compose.production.yml stop server
sh scripts/restore-database.sh ./backups/lol-auction-日期时间.dump --confirm-restore
docker compose --env-file deploy/.env.production -f deploy/docker-compose.production.yml start server
```

Windows 上使用 `restore-database.ps1 -BackupFile <文件> -ConfirmRestore`，并同样在恢复前停止、恢复后启动 `server`。

正式使用前至少演练一次“备份 → 新建测试房间 → 恢复 → 重连原房间”。备份文件应额外复制到另一台设备或对象存储，不能只保留在服务器本机。

## Windows 桌面客户端

本地发布构建：

```powershell
$env:VITE_SERVER_URL = "https://auction.example.com"
pnpm desktop:build
```

生成的 NSIS 安装包位于：

```text
apps/web/src-tauri/target/release/bundle/nsis/
```

GitHub 仓库还提供手动工作流 `Build Windows desktop client`。首次使用前，在仓库的
`Settings → Secrets and variables → Actions → Variables` 中创建：

```text
PUBLIC_SERVER_URL=https://auction.example.com
```

随后在 `Actions` 页面手动运行该工作流，并从构建结果的 Artifacts 下载安装包。安装包保留 30 天。

## 自动检查

每次推送和 Pull Request 都会自动执行：

```text
pnpm typecheck
pnpm test
pnpm build
```

## 正式发布前仍需决定

- 云服务器供应商、地区和域名。
- Windows 代码签名证书；未签名安装包可测试，但 Windows 会显示未知发布者警告。
- 是否加入签名式自动更新；第一版可以先通过群文件手动分发新版安装包。
