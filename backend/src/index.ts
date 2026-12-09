import http from 'node:http';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { connectDb, disconnectDb, getDbStatus } from './db.js';
import { createSocketServer } from './realtime/socket.js';
import { closeStaleActiveGamesOnStartup } from './services/checkpoints.js';

async function main(): Promise<void> {
  const config = loadConfig();
  let shuttingDown = false;
  let socketRuntime: ReturnType<typeof createSocketServer> | null = null;

  const app = createApp({
    config,
    getReadiness: () => ({
      mongo: getDbStatus().state,
      admission: shuttingDown ? 'unavailable' : 'ready',
    }),
    getLiveMetrics: () =>
      socketRuntime?.registry.getLiveMetrics() ?? {
        liveGames: 0,
        playersOnline: 0,
        asOf: new Date().toISOString(),
      },
    onPlayerAdmitted: async (player) => {
      await socketRuntime?.registry.getByGameId(player.gameId)?.registerAdmittedPlayer(player);
    },
    onUserLogout: (userId) => {
      socketRuntime?.disconnectUserSockets(userId);
    },
  });

  const server = http.createServer(app);
  socketRuntime = createSocketServer(server, config);

  // Start HTTP server so /api/v1/health/live and /ready (503 while DB is down) remain observable.
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, () => {
      server.off('error', reject);
      console.info(`[server] listening on http://localhost:${config.port} (env=${config.nodeEnv})`);
      resolve();
    });
  });

  try {
    await connectDb(config.mongodbUri);
    console.info('[server] connected to MongoDB');
    const interruptedCount = await closeStaleActiveGamesOnStartup();
    if (interruptedCount > 0) {
      console.info(
        `[server] closed ${interruptedCount} stale active game(s) from previous process`,
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown connection error';
    console.error(`[server] MongoDB connection failed (readiness will report 503): ${message}`);
  }

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.info(`[server] received ${signal}, shutting down`);

    await socketRuntime?.close();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await disconnectDb();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Startup failed';
  console.error(`[server] fatal startup error: ${message}`);
  process.exit(1);
});
