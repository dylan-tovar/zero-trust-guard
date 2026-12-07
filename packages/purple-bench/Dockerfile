# Build from the repository root: docker build -f packages/purple-bench/Dockerfile .
# A test tool for local use, never deployed: it keeps the whole workspace, which it starts services from.
FROM grafana/k6:2.4.0 AS k6

FROM node:26-alpine
RUN corepack enable
COPY --from=k6 /usr/bin/k6 /usr/local/bin/k6
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm turbo run build --filter=purple-bench --filter=demo-api --filter=risk-engine \
 && mkdir -p bench-results && chown node:node bench-results
USER node
ENTRYPOINT ["node", "packages/purple-bench/dist/cli.js", "run"]
