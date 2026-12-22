// Import FIRST in CLI entry points: reads .env / .env.local exactly as Next does for the app, so the worker and create-admin
// use the same database and settings. Variables already set in the environment win. (src/lib/config.ts reads env at import time.)
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", { info: () => {}, error: console.error });
