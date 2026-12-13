FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY server/package*.json ./
RUN npm ci --no-audit --no-fund --registry=https://registry.npmmirror.com
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
COPY server/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund --registry=https://registry.npmmirror.com && node -e "require('sharp')"
COPY --from=build /app/dist ./dist
COPY sql ./sql
USER node
CMD ["node", "dist/index.js"]
