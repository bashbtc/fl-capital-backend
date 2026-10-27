import { startTelemetry, stopTelemetry } from './instrumentation.js';
import type { RegisteredAppConfig } from './config/app.config.js';

async function main(): Promise<void> {
  startTelemetry();

  try {
    const [
      { NestFactory },
      { Logger },
      { AppModule },
      { configureApp },
      { appConfig },
    ] = await Promise.all([
      import('@nestjs/core'),
      import('nestjs-pino'),
      import('./app.module.js'),
      import('./configure-app.js'),
      import('./config/app.config.js'),
    ]);
    const app = await NestFactory.create(AppModule, { bufferLogs: true });

    app.useLogger(app.get(Logger));
    configureApp(app);
    await app.listen(app.get<RegisteredAppConfig>(appConfig.KEY).port);

    let shuttingDown = false;
    const shutdown = async (): Promise<void> => {
      if (shuttingDown) {
        return;
      }

      shuttingDown = true;
      await app.close();
      await stopTelemetry();
    };

    process.once('SIGINT', () => void shutdown());
    process.once('SIGTERM', () => void shutdown());
  } catch (error) {
    await stopTelemetry();
    throw error;
  }
}

await main();
