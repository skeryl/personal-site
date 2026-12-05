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

`/disco.json` at the repository root describes this service: a `web` service built from
`packages/dreidel-server/Dockerfile` with the repository root as the build context, listening on 8000. Disco's Caddy reverse proxy carries the WebSocket upgrade through without extra
configuration.

The `dreidel-server` job in `.github/workflows/deploy.yml` does the deploying, with the same
`DISCO_HOST` and `DISCO_API_KEY` secrets the PR previews use. On its first run it creates the
project `dreidel` at `https://dreidel.<disco host>` pointed at this repository's `main`; on every
run it asks Disco to deploy the pushed commit and follows the build log until it settles. The
repository is public, so Disco clones it without a GitHub app; that is also why a push does not
deploy by itself and the job has to ask.

The same workflows export `PUBLIC_DREIDEL_WS_URL=wss://dreidel.<disco host>` to the site build,
so the page connects there by default. Previews do too, which is why `ALLOWED_ORIGINS` is left
unset: the preview origins change with every PR.

To do any of it by hand instead:

```sh
disco projects:add --name dreidel --github skeryl/personal-site --branch main
disco deploy --project dreidel
disco logs --project dreidel
```

The image build installs only this package and `@sc/dreidel`, so it needs no access to the
private registry the site's root `package.json` points at.
