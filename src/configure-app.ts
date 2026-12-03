import { ApplicationErrorFilter } from './errors/http-error.js';
import { requestValidationError } from './errors/application-error.js';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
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

  // Identity, temporary credentials, and activity must not survive context changes in HTTP caches.
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.enableCors({
    origin: frontendOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'X-Impersonation-Context'],
  });
  app.enableCsrfProtection({ trustedOrigins: frontendOrigins });
  app.useSecurityHeaders({
    contentSecurityPolicy: {
      directives: {
        upgradeInsecureRequests: production ? true : null,
      },
    },
  });
  app.useGlobalFilters(new ApplicationErrorFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      stopAtFirstError: true,
      exceptionFactory: requestValidationError,
    }),
  );
  setupOpenApi(app, config.apiDocsEnabled);
}
