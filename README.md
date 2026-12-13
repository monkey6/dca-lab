# 4%定投法实验室 — Docker 部署包

把「定投实验室」打包成一个轻量容器：**Node.js 单进程同时提供网页 + 策略同步 API**，通过 GitHub Actions 自动构建镜像并推送到 **GitHub Container Registry（ghcr.io）**，最后部署到自己的服务器。

全程**本地不需要安装 Docker**——只需 git 把代码推到 GitHub，构建在云端完成。

> v3 更新：改为**账号登录**——打开网址先登录/注册，策略全部保存在服务器按账号隔离，前端**不存任何数据到浏览器**。换设备登录同一账号即可看到全部策略。数据用 Docker 数据卷持久化。

## 文件说明

| 文件 | 作用 |
|---|---|
| `index.html` | 应用本体（单文件前端，含登录与同步界面） |
| `server.js` | 零依赖后端：静态托管 + 账号与策略 API |
| `Dockerfile` | 基于 node:22-alpine 构建镜像 |
| `docker-compose.yml` | **服务器部署用**：一条命令启动/更新容器，数据目录映射 |
| `.dockerignore` | 构建时排除无关文件 |
| `.github/workflows/docker-publish.yml` | GitHub Actions 自动构建推送到 GHCR（核心） |
| `build-and-push.sh` | 本地手动构建推送脚本（备用，需本地 Docker） |

## 登录与数据是怎么工作的

- 打开网址先看到**登录页**：可注册新账号（用户名 3-32 位字母/数字/下划线/连字符，密码至少 6 位），或登录已有账号
- 登录后自动从服务器拉取**该账号自己的**策略；保存、删除、清空都**实时写回服务器**
- 不同账号的数据互相隔离，互不可见
- 前端**不保存任何策略到浏览器 localStorage**，数据只在服务端；关闭浏览器、换电脑，登录后都能看到
- 登录状态用 httpOnly cookie 维持（有效期 30 天），登出即失效
- 密码以 **scrypt 加盐哈希**存储，服务器上不保存明文

> 前提：必须通过 `http://服务器IP:端口` 访问才能登录。本地双击 `index.html`（file://）打开时没有后端，登录会失败——这是正常的，请用服务器网址访问。
>
> 注意：会话存在服务端内存里，**服务器/容器重启后需要重新登录一次**（策略数据不受影响，仍在数据卷里）。

---

## 完整步骤

### 前置：一个 GitHub 账号

去 https://github.com 注册/登录。GHCR 跟 GitHub 账号打通，**不用额外注册 Docker Hub、不用申请 Token**。

### 第 1 步：建 GitHub 仓库

1. 点右上角 **+** → **New repository**
2. Repository name 填 `dca-lab`（可自定）
3. 选 **Public** 或 **Private**：
   - 想让服务器免登录拉镜像 → 选 Public
   - 想私有 → 选 Private（服务器拉镜像需配 PAT，见文末）
4. **不要**勾选 "Add a README file"（保持空仓库，方便首次推送）
5. 点 **Create repository**，复制出现的仓库地址（形如 `https://github.com/你的用户名/dca-lab.git`）

### 第 2 步：开启 Actions 的写权限（重要）

新仓库默认 token 可能只读，会导致推包失败。

进入仓库 **Settings → Actions → General**，找到 **Workflow permissions**，勾选 **Read and write permissions**，点 Save。

### 第 3 步：推送代码

在本目录（`dca-docker`）打开终端执行：

```bash
git init
git add .
git commit -m "init dca-lab"
git branch -M main
git remote add origin https://github.com/你的用户名/dca-lab.git
git push -u origin main
```

推送成功后，打开仓库的 **Actions** 标签页，会看到一个名为 **Build & Push to GHCR** 的运行记录。点进去可看实时日志，约 1-2 分钟完成（首次稍慢）。

### 第 4 步：确认镜像已推送

构建成功后，在仓库页面左侧（或你的 GitHub 头像 → **Packages**）能看到 `dca-lab` 这个包。镜像地址为 `ghcr.io/你的用户名/dca-lab:latest`。

### 第 5 步：设置包可见性（关键）

GHCR 包**默认继承仓库可见性**，但首次常需手动确认：

进入包页面 → **Package settings** → **Change visibility**：
- 仓库是 Public → 设为 **Public**（这样服务器 `docker pull` 免登录）
- 仓库是 Private → 保持 **Inherit/Private**（服务器需配 PAT，见文末）

### 第 6 步：服务器部署（用 docker compose）

SSH 到你的服务器（需已装 Docker），把本目录的 `docker-compose.yml` 放到服务器任意目录，例如 `/opt/dca-lab/`：

```bash
mkdir -p /opt/dca-lab
cd /opt/dca-lab
# 把 docker-compose.yml 传上来（scp / 直接粘贴内容均可）

# 一条命令启动：自动拉取镜像并创建容器
docker compose up -d
```

浏览器打开 `http://服务器IP:8080` 即可使用。

compose 文件里已经配好了：镜像地址、端口 `8080:80`、数据目录映射 `./data:/app/data`、开机自启。**数据写在同目录的 `./data/` 下**，容器删除/重建都不丢。

常用命令：

```bash
docker compose up -d        # 启动 / 重建（改完 compose 后）
docker compose pull         # 拉取最新镜像
docker compose ps           # 看容器状态
docker compose logs -f      # 实时日志
docker compose down         # 停止并移除容器（data 目录数据保留）
```

> **`./data` 目录千万不要删**：策略账号和数据都在这里。删了等于清空云端数据。

> 想改端口或数据目录，不用改文件，用环境变量覆盖即可：
> ```bash
> DCA_PORT=9090 DCA_DATA_DIR=/opt/dca-lab/mydata docker compose up -d
> ```

> 镜像名里的用户名/仓库名必须是**小写**（workflow 已自动把大写归一化）。当前 compose 默认写的是 `ghcr.io/monkey6/dca-lab:latest`，换成你自己的仓库名即可。

---

## 常用操作

### 打版本标签发布

```bash
git tag v1.0
git push origin v1.0
```

Actions 会产出 `ghcr.io/你的用户名/dca-lab:v1.0`。

### 更新应用（数据不丢）

改完 `index.html` 或 `server.js` 后：

```bash
git add .
git commit -m "update"
git push
```

等 Actions 跑完，服务器上：

```bash
cd /opt/dca-lab
docker compose pull          # 拉取最新镜像
docker compose up -d         # 用新镜像重建容器（数据不丢）
```

因为数据映射在同一个 `./data` 目录，重建容器后云端策略**原封不动**。

### 备份云端数据

因为是目录映射，直接打包 `./data` 目录即可：

```bash
cd /opt/dca-lab
tar czf dca-backup-$(date +%F).tar.gz ./data
```

里面包含 `users.json`（账号哈希）和 `strategies.json`（策略快照）。恢复时解压回 `./data` 再 `docker compose up -d` 即可。

### 想用 80 端口 / 配域名

用环境变量覆盖即可：`DCA_PORT=80 docker compose up -d`。容器内部固定监听 80，前面挂 Nginx 反代并配域名、上 HTTPS 更稳妥。

### 私有仓库：服务器拉取需登录

若包是 Private，服务器拉取前先登录 GHCR：

1. GitHub → 头像 → **Settings → Developer settings → Personal access tokens → Tokens (classic)** → **Generate new token**
2. 只勾 `read:packages` 权限，生成后复制 token
3. 服务器上：

```bash
echo "你的TOKEN" | docker login ghcr.io -u 你的用户名 --password-stdin
docker pull ghcr.io/你的用户名/dca-lab:latest
```

---

## API 说明（供参考）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查，返回 `{"ok":true}` |
| POST | `/api/register` | 注册，body `{"username","password"}`，成功即登录 |
| POST | `/api/login` | 登录，body `{"username","password"}` |
| POST | `/api/logout` | 登出，清除会话 cookie |
| GET | `/api/me` | 当前登录用户，未登录返回 401 |
| GET | `/api/strategies` | 读取当前用户的策略（需登录） |
| POST | `/api/strategies` | 覆盖保存当前用户的策略，body `{"strategies":[...]}`（需登录） |

数据文件（都在数据卷 `/app/data` 下）：
- `users.json`：账号表，存 `salt` + `scrypt` 哈希，不含明文密码
- `strategies.json`：按用户名分区的策略快照

写入采用临时文件 + 改名的方式原子落盘，避免写一半崩溃损坏。

## 数据与安全说明

- 策略**只存服务端**，按账号隔离；前端不写浏览器 localStorage
- 密码 scrypt 加盐哈希存储；会话用 httpOnly cookie（JS 读不到，降低 XSS 盗取风险）
- **强烈建议给站点配置 HTTPS**：登录密码和策略在公网明文 HTTP 下可被中间人看到
- 会话存在服务端内存，重启后需重新登录（数据不丢）
- 镜像很小（Node alpine + 单页面，约 50MB 级），GitHub Actions 免费额度完全够个人使用

## 备用：本地手动构建（需本地 Docker）

```bash
docker build -t dca-lab:test .
DCA_IMAGE=dca-lab:test DCA_PORT=8080 docker compose up -d
curl http://127.0.0.1:8080/api/health   # 应返回 {"ok":true}
docker compose down
```

本地验证完想切回线上镜像，去掉 `DCA_IMAGE` 环境变量再 `docker compose up -d` 即可。
