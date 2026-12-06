# Один образ для api и worker: разная команда запуска.
FROM node:24-alpine
RUN corepack enable
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter api
COPY apps/api apps/api
# prisma.config.ts требует DATABASE_URL даже для generate; настоящий придёт из окружения при запуске
RUN DATABASE_URL=postgresql://build@localhost/build pnpm --filter api build
WORKDIR /app/apps/api
EXPOSE 3001
# Миграции и демо-исследование (если его ещё нет) — при каждом старте, оба шага идемпотентны
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/seed.js && node dist/main.js"]
