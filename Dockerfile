FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
# better-sqlite3 can compile if a matching prebuilt binary is unavailable.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY src ./src
COPY public ./public
COPY scripts/create-admin.js scripts/create-author.js scripts/create-reviewer.js scripts/migrate.js ./scripts/
# Railway mounts the persistent volume at runtime. Never seed it during build.
CMD ["node", "src/server.js"]
