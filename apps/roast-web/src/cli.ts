#!/usr/bin/env node
import { loadConfig } from './config.js';
import { startServer } from './server.js';

async function main(): Promise<void> {
  let cfg;
  try {
    cfg = loadConfig(process.env);
  } catch (err) {
    process.stderr.write(`roast-web: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
  const server = await startServer(cfg);
  process.stdout.write(`roast-web listening on http://${cfg.host}:${server.port}\n`);
  const stop = (): void => {
    void server.close().then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err: unknown) => {
  process.stderr.write(`roast-web: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
