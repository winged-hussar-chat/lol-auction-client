# Windows 家庭服务器与 Tailscale Funnel

本模式面向低于 10 人的非商业比赛：管理员自己的 Windows 电脑运行服务器，队长只使用桌面客户端。Tailscale Funnel 提供公开 HTTPS 地址，队长不需要安装 Tailscale，也不需要加入管理员的私人网络。

## 运行条件

- Windows 10 或 Windows 11 64 位。
- 比赛期间保持电脑开机、联网，并关闭自动睡眠和休眠。
- 至少预留约 4 GB 内存和 5 GB 磁盘空间。
- 使用个人 GitHub、Google、Microsoft 等公共邮箱账号登录 Tailscale Personal。
- Docker Desktop 使用 Linux containers。

## 1. 安装 Docker Desktop

从 Docker 官方网站安装 Docker Desktop：

```text
https://www.docker.com/products/docker-desktop/
```

安装程序提示启用 WSL 2 时允许启用。安装后启动 Docker Desktop，等待左下角或状态页面显示 Docker Engine 正在运行。

## 2. 安装并登录 Tailscale

从 Tailscale 官方网站安装 Windows 客户端：

```text
https://tailscale.com/download/windows
```

使用个人账号登录。管理员电脑是唯一需要安装和登录 Tailscale 的设备；队长通过 Funnel 的公开地址访问。

## 3. 首次启动

在资源管理器中双击：

```text
scripts/start-home-server.cmd
```

Windows 会显示管理员权限确认窗口；选择“是”。这是 Tailscale 在 Windows 上启用 Funnel 所必需的权限。

首次运行会：

1. 检查 Docker Desktop 和 Tailscale。
2. 读取本机稳定的 `*.ts.net` 名称。
3. 创建随机数据库密码并写入被 Git 忽略的 `deploy/.env.home`。
4. 构建并启动 PostgreSQL、服务端、网页端和本地网关。
5. 启用 Tailscale Funnel。

家庭服务器配置默认通过 AWS Public ECR 获取 Docker 官方基础镜像，以避免部分中国大陆网络无法连接 Docker Hub；无需注册 AWS 账号，也不会产生费用。

Tailscale 第一次启用 Funnel 时可能打开浏览器要求批准。批准后重新双击启动脚本即可。

脚本成功时会显示：

```text
Public URL: https://电脑名.你的网络.ts.net
Local URL:  http://127.0.0.1:8080
```

公开地址不是密码，但在完成测试前不要广泛传播。

## 4. 比赛前检查

双击：

```text
scripts/status-home-server.cmd
```

确认所有容器为运行或健康状态，并显示：

```text
Local health: ready
Public health: ready
```

随后使用手机关闭 Wi-Fi、改用移动网络访问 Public URL。这样才能确认它确实可以从家庭网络外部访问。

正式比赛前还应让至少一名队长从另一条网络完成一次创建/加入房间、报价和重连测试。

## 5. 停止与再次启动

比赛结束后双击：

```text
scripts/stop-home-server.cmd
```

它会先关闭公网 Funnel，再停止容器，但不会删除数据库。下次双击启动脚本会恢复同一份数据库。

不要执行带 `-v` 的 `docker compose down`，否则可能删除数据库卷。

## 6. 备份

双击：

```text
scripts/backup-home-server.cmd
```

备份写入 `backups` 文件夹。停止服务器时也会在关闭容器前自动创建一次备份。重要比赛前后应把备份复制到另一块磁盘或网盘。

## 7. 生成队长客户端

开发电脑可以直接双击：

```text
scripts/build-windows-client.cmd
```

脚本会读取当前 Funnel 地址、检查公网服务器，然后把安装包、`SHA256.txt` 和 `release-info.txt` 写入 `release` 文件夹。

也可以把公开地址写入 GitHub 仓库变量：

```text
Settings → Secrets and variables → Actions → Variables
PUBLIC_SERVER_URL=https://电脑名.你的网络.ts.net
```

然后运行 `Build Windows desktop client` 工作流。也可以在手动运行工作流时直接填写 `public_server_url`。生成的 `.exe` 已固定连接该 Funnel 地址，队长无需配置服务器。

分发时同时发送 [队长客户端使用说明](captain-client.md) 和 `SHA256.txt`。

## 8. 已知限制

- 电脑关机、睡眠、重启、断网，或 Docker/Tailscale 退出时，客户端无法连接。
- Windows 自动更新应避开比赛时间。
- Funnel 有带宽限制且不提供专用服务器 SLA；本项目流量很小，但仍需真实多人测试。
- 更换 Tailscale 网络或重新命名设备可能改变公开地址，届时需要重新构建客户端。
- 数据库端口 5432、服务端端口 3001 均未暴露；只有本机回环地址 `127.0.0.1:8080` 交给 Funnel。
