# 4%定投法实验室 — Docker 部署包

把「定投实验室」静态网页打包成轻量 Nginx 容器，通过 GitHub Actions 自动构建镜像并推送到 **GitHub Container Registry（ghcr.io）**，最后部署到自己的服务器。

全程**本地不需要安装 Docker**——只需 git 把代码推到 GitHub，构建在云端完成。

## 文件说明

| 文件 | 作用 |
|---|---|
| `index.html` | 应用本体（纯前端单文件，无外部依赖） |
| `Dockerfile` | 基于 nginx:1.27-alpine 构建镜像 |
| `nginx.conf` | 站点配置（UTF-8、gzip、入口页禁缓存） |
| `.dockerignore` | 构建时排除无关文件 |
| `.github/workflows/docker-publish.yml` | GitHub Actions 自动构建推送到 GHCR（核心） |
| `build-and-push.sh` | 本地手动构建推送脚本（备用，需本地 Docker） |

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

构建成功后，在仓库页面左侧（或你的 GitHub 头像 → **Packages**）能看到 `dca-lab` 这个包，点进去能看到标签：

- 推 main → `latest` 标签
- 打标签 `v1.0` → `v1.0` 标签
- 每次提交还带一个 `sha-xxxx` 标签便于追溯

镜像地址为 `ghcr.io/你的用户名/dca-lab:latest`。

### 第 5 步：设置包可见性（关键）

GHCR 包**默认继承仓库可见性**，但首次常需手动确认：

进入包页面 → **Package settings** → 找到 **Change visibility**：
- 仓库是 Public → 设为 **Public**（这样服务器 `docker pull` 免登录）
- 仓库是 Private → 保持 **Inherit/Private**（服务器需配 PAT，见文末）

### 第 6 步：服务器部署

SSH 到你的服务器（需已装 Docker）：

```bash
docker pull ghcr.io/你的用户名/dca-lab:latest
docker run -d --name dca-lab -p 8080:80 --restart unless-stopped ghcr.io/你的用户名/dca-lab:latest
```

浏览器打开 `http://服务器IP:8080` 即可使用。

> 注意：镜像名里的用户名/仓库名必须是**小写**（workflow 已自动把大写归一化），拉取时也用小写。

---

## 常用操作

### 打版本标签发布

```bash
git tag v1.0
git push origin v1.0
```

Actions 会产出 `ghcr.io/你的用户名/dca-lab:v1.0`。

### 更新应用

改完 `index.html` 后：

```bash
git add .
git commit -m "update"
git push
```

等 Actions 跑完，服务器上：

```bash
docker pull ghcr.io/你的用户名/dca-lab:latest
docker rm -f dca-lab
docker run -d --name dca-lab -p 8080:80 --restart unless-stopped ghcr.io/你的用户名/dca-lab:latest
```

### 想用 80 端口 / 配域名

把 `-p 8080:80` 改成 `-p 80:80`，前面挂 Nginx 反代并配域名更稳妥。容器内部固定监听 80。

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

## 数据说明

应用所有计算在浏览器本地完成；保存的策略存在**各自浏览器的 localStorage**，不上传服务器。多人访问时各自的数据互相隔离，无需数据库。

## 备用：本地手动构建（需本地 Docker）

若想在本地构建，用 Docker Hub 为目的地的旧方式：

```bash
chmod +x build-and-push.sh
./build-and-push.sh 你的DockerHub用户名 [标签]
```

或手动构建测试：

```bash
docker build -t dca-lab:test .
docker run -d --name dca-test -p 8080:80 dca-lab:test
curl -I http://127.0.0.1:8080   # 应返回 200
```

> 镜像体积很小（Nginx alpine + 单个 HTML，约 10MB 级），GitHub Actions 免费额度完全够个人使用。
