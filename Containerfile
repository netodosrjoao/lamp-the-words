FROM docker.io/library/node:24-trixie-slim

WORKDIR /app

COPY scripts/container-entrypoint.sh /usr/local/bin/container-entrypoint.sh

# Runs as root inside the container on purpose: with rootless podman, root maps
# to the host user, so files written to the bind mount (e.g. package-lock.json)
# stay owned by you on the host.
ENTRYPOINT ["container-entrypoint.sh"]
CMD ["npm", "run", "dev"]
