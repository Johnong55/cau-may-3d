FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/sim/package.json ./packages/sim/
COPY apps/client/package.json ./apps/client/
COPY apps/server/package.json ./apps/server/
RUN npm ci --ignore-scripts

COPY tsconfig.base.json ./
COPY packages/sim ./packages/sim
COPY apps/client ./apps/client
COPY apps/server ./apps/server
RUN npm run build --workspace=@caumay/sim && npm run build --workspace=@caumay/client && npm run build --workspace=@caumay/server

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=2567

COPY package.json package-lock.json ./
COPY packages/sim/package.json ./packages/sim/
COPY apps/client/package.json ./apps/client/
COPY apps/server/package.json ./apps/server/
RUN npm ci --omit=dev --ignore-scripts

COPY --from=builder /app/packages/sim/dist ./packages/sim/dist
COPY --from=builder /app/apps/client/dist ./apps/client/dist
COPY --from=builder /app/apps/server/dist ./apps/server/dist

USER node
EXPOSE 2567
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:2567/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/server/dist/index.js"]
