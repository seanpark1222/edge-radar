FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/core/package.json ./packages/core/
COPY apps/apify-actor/package.json ./apps/apify-actor/

RUN npm install --workspace=@edgeradar/core --workspace=@edgeradar/apify-actor --include-workspace-root=false

COPY packages/core ./packages/core
COPY apps/apify-actor ./apps/apify-actor

RUN npm run build --workspace=@edgeradar/core && npm run build --workspace=@edgeradar/apify-actor

FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

COPY package.json ./
COPY packages/core/package.json ./packages/core/
COPY apps/apify-actor/package.json ./apps/apify-actor/

RUN npm install --omit=dev --workspace=@edgeradar/core --workspace=@edgeradar/apify-actor --include-workspace-root=false \
    && npm cache clean --force

COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY --from=builder /app/apps/apify-actor/dist ./apps/apify-actor/dist

CMD ["node", "apps/apify-actor/dist/main.js"]
