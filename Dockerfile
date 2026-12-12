# 4%定投法实验室 - 应用容器（静态页面 + 策略云同步 API）
# 基于 Node.js Alpine，零第三方依赖，单进程同时服务页面与 API

FROM node:22-alpine

LABEL org.opencontainers.image.title="4%定投法实验室" \
      org.opencontainers.image.description="指数基金4%定投法：录入估值求解定投计划，账号登录后将策略保存到服务端，跨设备查看" \
      org.opencontainers.image.vendor="local"

WORKDIR /app

# 后端服务 + 前端页面
COPY server.js /app/server.js
COPY index.html /app/public/index.html

# 数据目录（用 volume 挂载即可持久化；不挂载则容器重建数据清空）
RUN mkdir -p /app/data
ENV PORT=80 \
    DATA_DIR=/app/data
VOLUME ["/app/data"]

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/api/health || exit 1

CMD ["node", "/app/server.js"]
