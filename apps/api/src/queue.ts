import { BullModule } from '@nestjs/bullmq';
import { env } from './env.js';

export const RUNS_QUEUE = 'runs';

const redis = new URL(env.REDIS_URL);
export const queueImports = [
  BullModule.forRoot({
    connection: {
      host: redis.hostname,
      port: Number(redis.port || 6379),
      password: redis.password || undefined,
    },
  }),
  BullModule.registerQueue({ name: RUNS_QUEUE }),
];
