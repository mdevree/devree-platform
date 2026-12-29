FROM node:24-alpine AS base

# Install dependencies only when needed
FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# Build the app
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Generate Prisma client
RUN npx prisma generate

# Build Next.js
RUN npm run build
# Run the internal reconciliation as the same app user with the same Prisma client.
RUN ./node_modules/.bin/esbuild scripts/sale-sync.ts --bundle --platform=node --external:@prisma/client --format=cjs --outfile=sale-sync.cjs

RUN ./node_modules/.bin/esbuild scripts/report-sync.ts --bundle --platform=node --external:@prisma/client --format=cjs --outfile=report-sync.cjs

# Production image
FROM base AS runner
WORKDIR /app

RUN apk add --no-cache ffmpeg
RUN npm install --no-save prisma@6.19.2

ARG APP_COMMIT_SHA=""
ARG APP_BUILD_TIME=""
ARG APP_IMAGE_TAG=""

ENV NODE_ENV=production
ENV APP_COMMIT_SHA=$APP_COMMIT_SHA
ENV APP_BUILD_TIME=$APP_BUILD_TIME
ENV APP_IMAGE_TAG=$APP_IMAGE_TAG

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --from=builder /app/sale-sync.cjs ./sale-sync.cjs
COPY --from=builder /app/report-sync.cjs ./report-sync.cjs
COPY entrypoint.sh ./entrypoint.sh

RUN chown -R nextjs:nodejs /app/.next

USER nextjs

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["sh", "entrypoint.sh"]
