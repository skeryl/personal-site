# Built by Disco with the repository root as the context (see /disco.json), so
# the shared rules package can be copied in next to the server.
FROM node:22-alpine AS build
WORKDIR /app

# A root manifest of just these two workspaces: the site's own root
# package.json pulls from a private registry that the image build has no
# token for, and the server does not need any of it.
RUN printf '{"private":true,"workspaces":["packages/dreidel","packages/dreidel-server"]}' > package.json
COPY packages/dreidel/package.json packages/dreidel/
COPY packages/dreidel-server/package.json packages/dreidel-server/
RUN npm install --no-audit --no-fund

COPY packages/dreidel packages/dreidel
COPY packages/dreidel-server packages/dreidel-server
RUN npm run check -w @sc/dreidel-server && npm run build -w @sc/dreidel-server

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/packages/dreidel-server/dist/index.mjs ./index.mjs
# ws is the one runtime dependency left outside the bundle (it has optional
# native add-ons that are better left to its own resolution).
COPY --from=build /app/node_modules/ws ./node_modules/ws
USER node
EXPOSE 8000
CMD ["node", "index.mjs"]
