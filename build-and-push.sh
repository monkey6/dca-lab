#!/usr/bin/env bash
# 一键构建 Docker 镜像并推送到 Docker Hub
# 用法: ./build-and-push.sh <你的DockerHub用户名> [标签，默认 latest]
set -euo pipefail

USER_NAME="${1:?用法: ./build-and-push.sh <DockerHub用户名> [标签]}"
IMAGE_NAME="${IMAGE_NAME:-dca-lab}"
TAG="${2:-latest}"
FULL_IMAGE="${USER_NAME}/${IMAGE_NAME}:${TAG}"

command -v docker >/dev/null 2>&1 || { echo "错误: 未找到 docker 命令，请先安装 Docker。"; exit 1; }

echo "==> [1/3] 构建镜像: ${FULL_IMAGE}"
docker build -t "${FULL_IMAGE}" .

echo "==> [2/3] 登录 Docker Hub（按提示输入用户名与密码/Access Token）"
docker login

echo "==> [3/3] 推送镜像: ${FULL_IMAGE}"
docker push "${FULL_IMAGE}"

echo ""
echo "完成！在你的服务器上部署（注意数据卷，别省 -v）:"
echo "  docker volume create dca-data"
echo "  docker pull ${FULL_IMAGE}"
echo "  docker run -d --name dca-lab -p 8080:80 -v dca-data:/app/data --restart unless-stopped ${FULL_IMAGE}"
echo "然后浏览器访问: http://<你的服务器IP>:8080"
