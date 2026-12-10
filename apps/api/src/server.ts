import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { createStore } from "@flux/store";
import { createApp } from "./app.js";

const store = createStore(process.env.DATABASE_URL);
const redisUrl = process.env.REDIS_URL;
const queue = redisUrl ? new Queue("flow-runs", { connection: new Redis(redisUrl, { maxRetriesPerRequest: null }) }) : undefined;
const app = await createApp({ store, queue, corsOrigin: process.env.CORS_ORIGIN, logger: true });
const port = Number(process.env.API_PORT ?? 4000);
await app.listen({ port, host: "0.0.0.0" });
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => { void app.close(); });
