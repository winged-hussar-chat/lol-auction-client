ARG NODE_IMAGE=node:22-slim
FROM ${NODE_IMAGE}

WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.19.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/game-core/package.json packages/game-core/package.json
COPY apps/server/package.json apps/server/package.json
RUN pnpm install --frozen-lockfile --filter @lol-auction/server... --filter @lol-auction/game-core

COPY packages/game-core packages/game-core
COPY apps/server apps/server
RUN pnpm --filter @lol-auction/game-core build && pnpm --filter @lol-auction/server build

ENV NODE_ENV=production
EXPOSE 3001
CMD ["node", "apps/server/dist/index.js"]
