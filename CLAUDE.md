# Personal Site

## Before committing

Always run `npx prettier --write .` from `packages/ui` before committing to ensure code is formatted. CI will reject unformatted code.

## Project structure

- Monorepo with npm workspaces: `packages/ui` (SvelteKit app), `packages/model` (types), `packages/spotify`, `packages/synth-builder`, `packages/dreidel` (game rules + wire protocol shared by site and server), `packages/dreidel-server` (WebSocket game server, deployed on Disco via `/disco.json`)
- Type checking: `npm run check` from `packages/ui`
- Linting: `npm run lint` from `packages/ui` (prettier + eslint)
