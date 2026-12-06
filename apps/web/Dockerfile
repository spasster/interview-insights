FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter web --ignore-scripts
COPY apps/web apps/web
RUN pnpm --filter web build

# Nuxt собирает самодостаточный сервер в .output: node_modules в итоговом образе не нужны
FROM node:24-alpine
WORKDIR /app
COPY --from=build /app/apps/web/.output .output
ENV PORT=3000 NUXT_API_URL=http://api:3001
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
