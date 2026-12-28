FROM node:26-slim
WORKDIR /app

# pnpm switches to the version in package.json by itself.
RUN npm install --global pnpm@12

# These come first, so a change in the code doesn't install everything again.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/bot/package.json apps/bot/
RUN pnpm install --frozen-lockfile --prod --filter @lithos/bot

COPY apps/bot apps/bot
WORKDIR /app/apps/bot
USER node

# Without this, Prisma sends usage data.
ENV DO_NOT_TRACK=1

# Every start brings the database up to date first.
CMD ["sh", "-c", "node_modules/.bin/prisma db migrate --no-advance-ref --quiet && exec node src/main.ts"]