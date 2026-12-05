set positional-arguments
set dotenv-load

# Host directory for app settings, mounted at /config.
export CONFIG_DIR := env("CONFIG_DIR", env("XDG_CONFIG_HOME", env("HOME") / ".config") / "writing")

# Start the editor (see `up`)
default: up

# Start the editor serving Markdown files from DIR (default: $DOCS_DIR from .env, then ./docs). Ctrl+C to stop
up dir="":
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
    export DOCS_DIR="$(realpath "$docs")"
    mkdir -p "$CONFIG_DIR"
    echo "Docs:   $DOCS_DIR"
    echo "Config: $CONFIG_DIR"
    echo "Editor: http://localhost:5173"
    podman compose up --build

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
