# dreidel-server

The WebSocket backend for the [dreidel exploration](../ui/src/lib/explorations/dreidel). One Node
process holds any number of tables; each table is a `GameController` from
[`@sc/dreidel`](../dreidel), the same package the page uses for offline play.

## Run it locally

```sh
npm run dev -w @sc/dreidel-server      # node --watch on src/index.ts, port 8000
curl localhost:8000/health             # {"ok":true,"rooms":0,"players":0}
```

The site's dev server points at `ws://localhost:8000` on localhost by default
(see `packages/ui/.env.example`).

## Configuration

| Variable          | Default   | Meaning                                                                              |
| ----------------- | --------- | ------------------------------------------------------------------------------------ |
| `PORT`            | `8000`    | HTTP and WebSocket port. Disco routes to it from `/disco.json`.                      |
| `HOST`            | `0.0.0.0` | Bind address.                                                                        |
| `ALLOWED_ORIGINS` | _(any)_   | Comma-separated browser origins allowed to connect, e.g. `https://skeryl.github.io`. |
| `MAX_ROOMS`       | `500`     | Refuse to open more tables than this.                                                |

## Deploy on Disco

`/disco.json` at the repository root describes this service: a `web` service
built from `packages/dreidel-server/Dockerfile` with the repository root as
the build context, listening on 8000. Disco's Caddy reverse proxy carries the
WebSocket upgrade through without extra configuration.

```sh
# once, against the Disco host that already runs the PR previews
disco projects:add --name dreidel --github skeryl/personal-site --branch main
#   add --domain dreidel.example.com to serve it from your own name; without
#   it the project is served from dreidel.<your disco host>

disco env:set --project dreidel ALLOWED_ORIGINS=https://skeryl.github.io
disco deploy --project dreidel
disco logs --project dreidel
```

Then set `PUBLIC_DREIDEL_WS_URL=wss://<that domain>` where the site is built
(a repository variable read by the Pages workflow, or `.env` locally) so the
page connects there by default. Until then the page's "server" field takes
any address.

Every push to `main` redeploys the project. The image build installs only
this package and `@sc/dreidel`, so it needs no access to the private
registry the site's root `package.json` points at.
