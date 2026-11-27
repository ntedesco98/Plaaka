import { buildApp } from './app.js';
import { loadBusinessConfig, loadEnv } from './config.js';

const env = loadEnv();
const app = await buildApp({ env, business: loadBusinessConfig(env.BUSINESS_CONFIG_PATH) });
await app.listen({ host: env.HOST, port: env.PORT });
