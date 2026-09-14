# 两阶段即可：静态站点不需要运行时 Node。
FROM node:22-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine AS runner

# 与 PicLite 保持一致的端口习惯，便于直接替换部署。
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 3456

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3456/ >/dev/null 2>&1 || exit 1

CMD ["nginx", "-g", "daemon off;"]
