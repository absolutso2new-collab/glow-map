# Glow: сервер + веб-версия в одном контейнере (Render, Railway, Fly.io, любой VPS)
FROM node:20-alpine AS web
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund --ignore-scripts
COPY client/ ./
RUN npx tsc && npx vite build

FROM node:20-alpine AS api
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/ ./
RUN npm run build && npm prune --omit=dev

FROM node:20-alpine
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data WEB_DIR=/app/client/dist
WORKDIR /app/server
COPY --from=api /app/server ./
COPY --from=web /app/client/dist /app/client/dist
# Данные: том в /data (docker run -v glow-data:/data) или Postgres через DATABASE_URL
EXPOSE 3000
CMD ["node", "dist/index.js"]
