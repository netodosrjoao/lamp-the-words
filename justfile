set positional-arguments
set dotenv-load

# Host directory for app settings, mounted at /config.
export CONFIG_DIR := env("CONFIG_DIR", env("XDG_CONFIG_HOME", env("HOME") / ".config") / "lamp-the-words")

# Published release image.
image := "ghcr.io/netodosrjoao/lamp-the-words"

# Start the editor (see `up`)
default: up

# Development: serve Markdown files from DIR (default: $DOCS_DIR from .env, then ./docs). Ctrl+C to stop
up dir="":
    #!/usr/bin/env bash
    set -euo pipefail
    export DOCS_DIR="$({{ just_executable() }} _docs-dir "${1:-}")"
    mkdir -p "$CONFIG_DIR"
    echo "Docs:   $DOCS_DIR"
    echo "Config: $CONFIG_DIR"
    echo "Editor: http://localhost:5173"
    podman compose up --build

# Run a release image (default: the latest published one) serving DIR. Ctrl+C to stop
run dir="" image=(image + ":latest"):
    #!/usr/bin/env bash
    set -euo pipefail
    docs="$({{ just_executable() }} _docs-dir "${1:-}")"
    mkdir -p "$CONFIG_DIR"
    echo "Docs:   $docs"
    echo "Config: $CONFIG_DIR"
    echo "Editor: http://localhost:8080"
    pull=newer
    [[ "$2" == localhost/* ]] && pull=never
    podman run --rm --init --pull="$pull" -p 127.0.0.1:8080:8080 \
        -v "$docs:/docs:z" -v "$CONFIG_DIR:/config:z" "$2"

# Build the release image locally (try it with `just run DIR localhost/lamp-the-words`)
build-release:
    podman build --target release -t localhost/lamp-the-words .

# Bump the version, commit and tag on main (then push to publish), e.g. `just release 0.2.0`
release version:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ "$(git branch --show-current)" != main ]; then echo "error: release from main" >&2; exit 1; fi
    if [ -n "$(git status --porcelain)" ]; then echo "error: working tree not clean" >&2; exit 1; fi
    podman compose run --rm --no-deps app npm run check
    podman compose run --rm --no-deps app npm version --no-git-tag-version --allow-same-version "$1"
    # Nothing to commit when package.json already has this version (e.g. the first release).
    git diff --quiet || git commit -q -am "chore: release v$1"
    git tag -a "v$1" -m "v$1"
    echo "Tagged v$1. Publish with: git push origin main v$1"

# Resolve the docs directory: argument, then $DOCS_DIR, then ./docs (created)
[private]
_docs-dir dir="":
    #!/usr/bin/env bash
    set -euo pipefail
    docs="${1:-${DOCS_DIR:-}}"
    if [ -z "$docs" ]; then
        docs=./docs
        mkdir -p "$docs"
    fi
    if [ ! -d "$docs" ]; then
        echo "error: directory not found: $docs" >&2
        exit 1
    fi
    realpath "$docs"

# Stop and remove the containers
down:
    podman compose down

# Follow the logs of all services
logs:
    podman compose logs -f

# Run npm inside the container, e.g. `just npm add marked`
npm *args:
    podman compose run --rm --no-deps app npm "$@"

# Run lint, format check and tests (what CI runs)
check:
    podman compose run --rm --no-deps app npm run check

# Run the tests
test:
    podman compose run --rm --no-deps app npm test

# Format all files with Prettier
format:
    podman compose run --rm --no-deps app npm run format

# Open a shell inside the container
shell:
    podman compose run --rm --no-deps app sh

# Stop everything and delete the node_modules volume (full reset)
clean:
    podman compose down --volumes
