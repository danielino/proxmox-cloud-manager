# ─── Build stage ──────────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

# Copy all workspace manifests first (cache layer for npm install)
COPY package.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY shared/package.json ./shared/

# Install all workspace deps from root
RUN npm install --ignore-scripts

# Copy source
COPY tsconfig.json ./
COPY shared/ ./shared/
COPY frontend/ ./frontend/

# Build-time env for Vite (injected via docker-compose build args)
ARG VITE_API_BASE_URL=/api
ARG VITE_WS_URL=/ws

ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_WS_URL=$VITE_WS_URL

# Build shared types first, then frontend
RUN npm run build --workspace=shared
RUN npm run build --workspace=frontend

# ─── Production stage (nginx) ─────────────────────────────────────────────────
FROM nginx:1.27-alpine AS production

COPY --from=builder /app/frontend/dist /usr/share/nginx/html
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/health || exit 1
