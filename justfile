set positional-arguments

# Build if needed, install dependencies and start the dev server (Ctrl+C to stop)
default: up

# Build if needed, install dependencies and start the dev server (Ctrl+C to stop)
up:
    @echo "Editor: http://localhost:5173"
    podman compose up --build

# Stop and remove the containers
down:
    podman compose down

# Follow the dev server logs
logs:
    podman compose logs -f

# Run npm inside the container, e.g. `just npm add marked`
npm *args:
    podman compose run --rm app npm "$@"

# Open a shell inside the container
shell:
    podman compose run --rm app sh

# Stop everything and delete the node_modules volume (full reset)
clean:
    podman compose down --volumes
