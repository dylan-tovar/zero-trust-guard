# Build from the repository root: docker build -f apps/risk-engine/Dockerfile .
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm turbo run build --filter=risk-engine \
 && pnpm --filter risk-engine deploy --prod --legacy /out \
 && cp -r apps/risk-engine/dist /out/dist

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
# The audit anchor lives here; mount a volume on it so the anchor survives the container.
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
