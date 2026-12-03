# syntax=docker/dockerfile:1
# Cal — web build → Go server binary → slim runtime. Needs an external
# Postgres (DATABASE_URL); see docker-compose.yml.

FROM node:22-alpine AS web
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/api-client/package.json packages/api-client/package.json
RUN npm ci
COPY packages/api-client packages/api-client
COPY apps/web apps/web
RUN npm run build -w @cal/web

FROM golang:1.26 AS server
WORKDIR /src
COPY apps/api/go.mod apps/api/go.sum ./
RUN go mod download
COPY apps/api ./
RUN CGO_ENABLED=0 go build -o /out/cal ./cmd/server

FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates tzdata curl \
 && rm -rf /var/lib/apt/lists/* \
 && useradd -m -u 10001 cal \
 && mkdir -p /data && chown cal:cal /data
COPY --from=server /out/cal /usr/local/bin/cal
COPY --from=web /src/apps/web/dist /app/web
USER cal
ENV DATA_DIR=/data WEB_DIR=/app/web PORT=8080

EXPOSE 8080
VOLUME /data
HEALTHCHECK --start-period=30s --interval=30s --timeout=5s \
  CMD curl -fsS http://localhost:8080/api/health || exit 1
CMD ["cal"]
