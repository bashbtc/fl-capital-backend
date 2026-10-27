import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Module } from '@nestjs/common';
import { MfaService } from '@nestjs/authentication';
import { Test } from '@nestjs/testing';
import { format } from 'prettier';
import { DataSource } from 'typeorm';
import { AppController } from '../src/app.controller.js';
import { AppService } from '../src/app.service.js';
import { AuthenticationController } from '../src/auth/controller/authentication.controller.js';
import { MfaController } from '../src/auth/controller/mfa.controller.js';
import { PasswordController } from '../src/auth/controller/password.controller.js';
import { AuthCookieService } from '../src/auth/service/auth-cookie.service.js';
import { AuthenticationService } from '../src/auth/service/authentication.service.js';
import { HealthController } from '../src/health/health.controller.js';
import { createOpenApiDocument } from '../src/openapi/create-openapi-document.js';
import { SessionsController } from '../src/sessions/controller/sessions.controller.js';
import { SessionsService } from '../src/sessions/service/sessions.service.js';
import { UsersController } from '../src/users/controller/users.controller.js';
import { UsersService } from '../src/users/service/users.service.js';

const inertProvider = (
  provide: abstract new (...args: never[]) => unknown,
) => ({
  provide,
  useValue: {},
});

@Module({
  controllers: [
    AppController,
    HealthController,
    AuthenticationController,
    PasswordController,
    MfaController,
    SessionsController,
    UsersController,
  ],
  providers: [
    inertProvider(AppService),
    inertProvider(DataSource),
    inertProvider(AuthenticationService),
    inertProvider(AuthCookieService),
    inertProvider(MfaService),
    inertProvider(SessionsService),
    inertProvider(UsersService),
  ],
})
class OpenApiApplicationModule {}

export async function generateOpenApi(
  outputPath = resolve(process.cwd(), 'openapi.json'),
): Promise<void> {
  const module = await Test.createTestingModule({
    imports: [OpenApiApplicationModule],
  }).compile();
  const app = module.createNestApplication({ logger: false });

  try {
    await app.init();
    const serialized = JSON.stringify(createOpenApiDocument(app));
    await writeFile(outputPath, await format(serialized, { parser: 'json' }));
  } finally {
    await app.close();
  }
}

const entrypoint = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : null;

if (entrypoint === import.meta.url) {
  await generateOpenApi();
}
