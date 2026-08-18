# Oracle Always Free 上线清单

本方案用于低于 10 人的日常测试和小规模比赛，目标服务器月租为 0。不要在 Oracle 控制台选择未标记 `Always Free-eligible` 的资源。

## 1. 注册时选择

- 账户类型：个人账户。
- 主区域：优先选择离主要参与者较近且能够创建 A1 实例的区域。
- 主区域决定 Always Free 计算资源的位置，注册后不要依赖能够迁移主区域。
- 不需要为了本项目升级为付费账户。
- 不要把登录密码、信用卡信息、API 密钥或完整私钥发送给任何人。

## 2. 创建计算实例

在 `Compute → Instances → Create instance` 中选择：

- Image：Ubuntu 24.04，必须是 ARM/aarch64 可用镜像。
- Shape：`VM.Standard.A1.Flex`，页面必须显示 `Always Free-eligible`。
- OCPU：1。
- Memory：4 GB。
- Boot volume：50 GB，保持在免费块存储额度内。
- Networking：创建新的 VCN 和公共子网，并分配 Public IPv4 address。
- SSH：下载新生成的私钥并妥善保存；私钥不能提交到 Git。

如果出现 `Out of host capacity`，不要改选收费 Shape。先尝试同一区域的其他可用域，或者稍后重试。

## 3. 网络规则

为实例使用的安全列表或网络安全组加入以下有状态入站规则：

| 来源 CIDR | 协议 | 目标端口 | 用途 |
| --- | --- | --- | --- |
| 自己当前公网 IP `/32` | TCP | 22 | SSH 管理 |
| `0.0.0.0/0` | TCP | 80 | HTTPS 证书签发和跳转 |
| `0.0.0.0/0` | TCP | 443 | 网页、API 和实时连接 |
| `0.0.0.0/0` | UDP | 443 | HTTP/3，可选 |

不要向公网开放 3001 或 5432。服务器系统防火墙也必须允许 80/443；Oracle 云网络规则与系统防火墙缺一不可。

## 4. 第一次 SSH 登录

Windows PowerShell 示例：

```powershell
ssh -i C:\安全路径\oracle-ssh.key ubuntu@服务器公网IP
```

连接后克隆仓库并安装 Docker：

```bash
git clone https://github.com/winged-hussar-chat/lol-auction-client.git
cd lol-auction-client
sh scripts/install-docker-ubuntu.sh
```

脚本结束后退出 SSH 并重新连接，使 Docker 用户组权限生效。

## 5. 免费域名与 HTTPS

生产配置只需要一个域名。网页、REST API、健康检查和 Socket.IO 实时连接共享同一 HTTPS 地址。

可以先使用可靠的免费动态 DNS 子域名，将它解析到 Oracle 实例的公共 IP。取得域名后：

```bash
cp deploy/.env.production.example deploy/.env.production
nano deploy/.env.production
```

需要填写：

```dotenv
PUBLIC_DOMAIN=你的完整域名
ACME_EMAIL=你的证书通知邮箱
POSTGRES_PASSWORD=至少32位随机英文字母和数字
```

随后启动：

```bash
docker compose --env-file deploy/.env.production -f deploy/docker-compose.production.yml up -d --build
docker compose --env-file deploy/.env.production -f deploy/docker-compose.production.yml ps
```

## 6. 验证

用浏览器访问：

```text
https://你的域名/
https://你的域名/health/live
https://你的域名/health/ready
```

三个地址都正常以后，再将同一个地址写入 GitHub 仓库变量 `PUBLIC_SERVER_URL`，运行 Windows 桌面客户端构建。

## 7. 免费实例风险控制

- 每次重要比赛前运行 `sh scripts/backup-database.sh`。
- 将生成的备份下载到自己的电脑，不要只保留在免费服务器上。
- 定期登录 Oracle 控制台并查看实例、账单和 Oracle 通知邮件。
- 如果实例被回收或区域容量不足，可以在新实例上恢复备份，或临时迁移至按月云服务器。
