# lamp the words

A minimal, distraction-free page for writing Markdown, driven by vim keys.

- **Rendered as you write**: headings, emphasis, lists, quotes, links and
  images look like the final text; the Markdown only shows on the line under
  the cursor.
- **Vim everywhere**: the editor is CodeMirror 6 with a full vim layer, and the
  file browser moves with `hjkl`.
- **Plain files**: it edits the `.md` files in a folder you choose. Pasted or
  dropped images are saved in an `assets/` folder next to the document, so
  everything stays readable by any other Markdown tool.
- Centered text column, light/dark theme, adjustable width, font and spacing.

## Run it

You need [podman](https://podman.io) (or Docker) and, for the shortcuts below,
[just](https://just.systems).

```sh
just run ~/texts
```

Then open <http://localhost:8080>. This pulls the latest published image and
serves the Markdown files in `~/texts`. Settings are kept in
`$XDG_CONFIG_HOME/lamp-the-words` (`~/.config/lamp-the-words` by default).

Without `just`:

```sh
podman run --rm --init -p 127.0.0.1:8080:8080 \
  -v ~/texts:/docs:z \
  -v ~/.config/lamp-the-words:/config:z \
  ghcr.io/netodosrjoao/lamp-the-words:latest
```

The container runs as root on purpose: with rootless podman that maps to your
user, so your files keep their owner. With rootful Docker, add
`--user "$(id -u):$(id -g)"`.

## Keys

| Where        | Key                | Action                                           |
| ------------ | ------------------ | ------------------------------------------------ |
| Start page   | `n`                | Open today's file (`yyyy-mm-dd.md`), creating it |
|              | `e` / `-`          | File browser                                     |
|              | `s`                | Settings                                         |
| Editor       | `:w`, `Ctrl+S`     | Save                                             |
|              | `:q`, `:wq`        | Close the file (after saving, for `:wq`)         |
|              | `:e path`          | Open a file (`.md` is added when missing)        |
|              | `-`, `:Ex`         | File browser                                     |
|              | `:settings`        | Settings (`:set` is still vim's own)             |
|              | `Ctrl+V` (insert)  | Paste an image                                   |
| File browser | `j` `k` `gg` `G`   | Move                                             |
|              | `l` / `Enter`, `h` | Open or expand / collapse or go to the parent    |
|              | `a`                | New file in the selected folder                  |
|              | `r`, `q` / `Esc`   | Reload, close                                    |

Saving never overwrites changes made to the file elsewhere since it was
opened: the save is refused and nothing is lost.

## Configuration

Environment variables of the image:

| Variable        | Default   | Meaning                                                 |
| --------------- | --------- | ------------------------------------------------------- |
| `PORT`          | `8080`    | Listening port                                          |
| `DOCS_ROOT`     | `/docs`   | Folder with the Markdown files                          |
| `SETTINGS_ROOT` | `/config` | Folder for `settings.json`                              |
| `ALLOWED_HOSTS` | (empty)   | Extra host names to accept, comma-separated (see below) |

The server only answers requests addressed to `localhost`, `127.0.0.1` or
`[::1]`, and refuses writes coming from other sites. This protects your files
from web pages open in the same browser. To reach it by another name (for
example on your LAN), publish the port on that interface and list the name in
`ALLOWED_HOSTS`. There is no authentication, so only do this on a network you
trust.

## Development

```sh
just up ~/texts   # Vite dev server + API with live reload, http://localhost:5173
just check        # lint, formatting and tests (what CI runs)
just format       # format everything with Prettier
just npm add pkg  # npm runs inside the container; no Node needed on the host
just --list       # all recipes
```

`DOCS_DIR` and `CONFIG_DIR` can be set in a `.env` file (see `.env.example`).

Layout:

- `src/`: front end (CodeMirror editor, live preview, file browser, settings).
- `server/`: HTTP API and static file server, Node built-ins only.
- `tests/`: `node:test` suites for the API and the pure front-end helpers.
- `Containerfile`: `dev` target for compose, `release` target for the image.

## Releasing

```sh
just release 0.2.0          # on a clean main: checks, bumps, commits and tags
git push origin main v0.2.0 # CI publishes the image and the GitHub release
```

The `Release` workflow runs the full CI, verifies the tag matches
`package.json`, pushes `ghcr.io/netodosrjoao/lamp-the-words` (`0.2.0`, `0.2`
and `latest`, for amd64 and arm64) and creates the release with generated
notes.

## License

[GPL-3.0-only](LICENSE).
