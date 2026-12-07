# Build from the repository root: docker build -f apps/demo-api/Dockerfile .
FROM node:26-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm turbo run build --filter=demo-api \
 && pnpm --filter demo-api deploy --prod --legacy /out \
 && cp -r apps/demo-api/dist /out/dist

FROM node:26-alpine
ENV NODE_ENV=production
# The app only runs `node`. Package managers are attack surface (and where the image scanner finds most CVEs).
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
