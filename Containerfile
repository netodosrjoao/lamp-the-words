ARG NODE_IMAGE=docker.io/library/node:24-trixie-slim

# Runs as root inside the container on purpose: with rootless podman, root maps
# to the host user, so files written to bind mounts (your texts, settings,
# package-lock.json) stay owned by you on the host. With rootful Docker, pass
# `--user "$(id -u):$(id -g)"` instead.

# --- dev: Vite + API with the source bind-mounted (see compose.yaml) ---------
FROM ${NODE_IMAGE} AS dev
WORKDIR /app
COPY scripts/container-entrypoint.sh /usr/local/bin/container-entrypoint.sh
ENTRYPOINT ["container-entrypoint.sh"]
CMD ["npm", "run", "dev"]

# --- build: the front end, on the build machine's own platform ---------------
# The output is plain HTML/CSS/JS, so multi-arch images never emulate this step.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

# --- release: Node, the server and the built front end (default target) ------
# The server only uses Node built-ins, so no node_modules ship in the image.
FROM ${NODE_IMAGE} AS release
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    DOCS_ROOT=/docs \
    SETTINGS_ROOT=/config \
    STATIC_ROOT=/app/dist
COPY package.json ./
COPY server ./server
COPY --from=build /app/dist ./dist
VOLUME ["/docs", "/config"]
EXPOSE 8080
CMD ["node", "server/index.js"]
