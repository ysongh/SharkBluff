# Shark Bluff game server (PRP §8): Fastify + SSE + pg, run from TypeScript with tsx.
# Build from the repository root (the server uses the workspace packages):
#   docker build -f apps/server/Dockerfile -t sharkbluff-server .
# Configuration comes only from the platform's environment variables (see
# .env.example); no .env file, key or certificate is copied into the image.
FROM node:22.12.0-bookworm-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app
RUN corepack enable

# Manifests first, so the dependency layer is cached across code changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY packages/core/package.json packages/core/
COPY packages/hedera/package.json packages/hedera/
COPY packages/ens/package.json packages/ens/
RUN pnpm install --frozen-lockfile --filter @shark-bluff/server...

COPY packages packages
COPY apps/server apps/server
# The server refuses to start with pending migrations; it reads them from here (pnpm db:migrate applies them).
COPY supabase/migrations supabase/migrations

USER node
WORKDIR /app/apps/server
EXPOSE 8787
CMD ["node", "--import", "tsx", "src/index.ts"]
