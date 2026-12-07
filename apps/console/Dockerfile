# Build from the repository root: docker build -f apps/console/Dockerfile .
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm --filter console build
# The server bundle reaches `pg` through the trimmed dependency store, but the operator command is a plain
# Node script that resolves it from the app folder, so link it there.
RUN STORE=apps/console/.next/standalone/node_modules/.pnpm \
 && PG_DIR=$(find "$STORE" -maxdepth 4 -type d -path '*/pg@*/node_modules/pg' | head -n 1) \
 && test -n "$PG_DIR" \
 && mkdir -p apps/console/.next/standalone/apps/console/node_modules \
 && ln -s "/app/${PG_DIR#apps/console/.next/standalone/}" apps/console/.next/standalone/apps/console/node_modules/pg

FROM node:24-alpine
ENV NODE_ENV=production
# The app only runs `node`. Package managers are attack surface (and where the image scanner finds most CVEs).
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
# The standalone output is a trimmed copy of the app with only the dependencies it uses.
COPY --from=build --chown=node:node /repo/apps/console/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/console/.next/static ./apps/console/.next/static
COPY --from=build --chown=node:node /repo/apps/console/public ./apps/console/public
# What the server reads or runs besides the bundle: the migrations, and the command that creates operators.
COPY --from=build --chown=node:node /repo/apps/console/package.json ./apps/console/package.json
COPY --from=build --chown=node:node /repo/apps/console/migrations ./apps/console/migrations
COPY --from=build --chown=node:node /repo/apps/console/scripts ./apps/console/scripts
COPY --from=build --chown=node:node /repo/apps/console/src/server ./apps/console/src/server
WORKDIR /app/apps/console
USER node
EXPOSE 3001
CMD ["node", "server.js"]
