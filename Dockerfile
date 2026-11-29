# syntax=docker/dockerfile:1
# Multi-arch image (linux/amd64, linux/arm64). The build stage always runs on the build
# machine's native platform – its output (static files) is architecture independent – so
# ARM images build quickly without emulating npm/vite under QEMU.

FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src
RUN npm run build
# writable cache dir for the runtime image, created here so the runtime stage needs no RUN step
# (lets buildx produce arm64 images without QEMU emulation)
RUN mkdir -p /out/.cache/horizons

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=5501
WORKDIR /app
# server.mjs has no npm dependencies: only the built app and the server are needed
COPY --from=build /app/dist ./dist
COPY package.json server.mjs ./
COPY --from=build --chown=node:node /out/.cache ./.cache
USER node
EXPOSE 5501
VOLUME ["/app/.cache"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1
CMD ["node", "server.mjs"]
