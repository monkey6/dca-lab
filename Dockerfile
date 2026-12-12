# 4%定投法实验室 - 静态 Web 应用容器
# 基于轻量 Nginx，无运行时依赖

FROM nginx:1.27-alpine

LABEL org.opencontainers.image.title="4%定投法实验室" \
      org.opencontainers.image.description="指数基金4%定投法：录入估值，自动求解份数/步长并生成定投计划" \
      org.opencontainers.image.vendor="local"

# 移除 Nginx 默认欢迎页，放入应用
RUN rm -f /usr/share/nginx/html/index.html
COPY index.html /usr/share/nginx/html/index.html

# 自定义站点配置（UTF-8、gzip、SPA 回退、禁缓存入口页）
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
