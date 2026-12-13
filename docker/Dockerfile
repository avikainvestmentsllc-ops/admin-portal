# syntax=docker/dockerfile:1
# Build-once web image: the bundle is built here with no environment in it (npm run build:artifact,
# see vite-runtime-config.js) and the SAME image is deployed to test and then production. Each
# environment differs only in the container's env vars, which docker/write-config.sh turns into
# /config.js when the container starts.
#
#   docker build -f docker/Dockerfile -t ghcr.io/avikainvestmentsllc-ops/<app>:<git-sha> .
#   docker run -e APP_ENV=test -e VITE_API_BASE_URL=https://api.test.myhouselease.com … -p 8081:80 <image>

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build:artifact

FROM nginx:1.29-alpine
# Space-separated VITE_* vars the container refuses to start without.
ARG REQUIRED_CONFIG="VITE_API_BASE_URL"
ENV APP_REQUIRED_CONFIG=${REQUIRED_CONFIG}
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=755 docker/write-config.sh /docker-entrypoint.d/40-write-config.sh
COPY --from=build /app/dist /usr/share/nginx/html
