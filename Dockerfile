FROM node:26-slim
WORKDIR /app

COPY scripts/install-postgres-client.sh /tmp/
RUN sh /tmp/install-postgres-client.sh && rm -rf /var/lib/apt/lists/*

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

# Every start can fill an empty database with a backup, and brings the database up to date. Prisma
# reports its progress as errors, which is what 2>&1 is for.
CMD ["sh", "-c", "node src/restore.ts && node_modules/.bin/prisma db migrate --no-advance-ref --quiet 2>&1 && exec node src/main.ts"]
