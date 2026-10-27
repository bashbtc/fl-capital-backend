import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { appConfig, type RegisteredAppConfig } from './config/app.config.js';
import { setupOpenApi } from './openapi/setup-openapi.js';

interface TrustProxyApplication {
  set(setting: 'trust proxy', value: boolean | number | string): void;
}

export function configureApp(app: INestApplication): void {
  const config = app.get<RegisteredAppConfig>(appConfig.KEY);
  const frontendOrigins = [...config.frontendOrigins];
  const production = config.nodeEnvironment === 'production';
  const express = app.getHttpAdapter().getInstance() as TrustProxyApplication;

  express.set('trust proxy', config.trustProxy);

  app.enableCors({
    origin: frontendOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type'],
  });
  app.enableCsrfProtection({ trustedOrigins: frontendOrigins });
  app.useSecurityHeaders({
    contentSecurityPolicy: {
      directives: {
        upgradeInsecureRequests: production ? true : null,
      },
    },
  });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      stopAtFirstError: true,
    }),
  );
  setupOpenApi(app, config.apiDocsEnabled);
}
