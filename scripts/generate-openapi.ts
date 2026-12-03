import { CompanyCheckController } from '../src/company-checks/controller/company-check.controller.js';
import { CompanyCheckService } from '../src/company-checks/service/company-check.service.js';
import { InvestorsController } from '../src/investors/controller/investors.controller.js';
import { InvestorsService } from '../src/investors/service/investors.service.js';
import { CustomerOwnershipController } from '../src/customers/controller/customer-ownership.controller.js';
import { CustomerOwnershipService } from '../src/customers/service/customer-ownership.service.js';
import { CustomersController } from '../src/customers/controller/customers.controller.js';
import { KycController } from '../src/kyc/controller/kyc.controller.js';
import { KycService } from '../src/kyc/service/kyc.service.js';
import { CustomerDocumentsController } from '../src/documents/controller/customer-documents.controller.js';
import { CustomersService } from '../src/customers/service/customers.service.js';
import { CustomerDocumentsService } from '../src/documents/service/customer-documents.service.js';
import { AuditContextFactory } from '../src/audit/service/audit-context.factory.js';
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
import { UserAdministrationService } from '../src/users/service/user-administration.service.js';
import { UsersService } from '../src/users/service/users.service.js';
import { ImpersonationController } from '../src/impersonation/controller/impersonation.controller.js';
import { ImpersonationService } from '../src/impersonation/service/impersonation.service.js';

const inertProvider = (
  provide: abstract new (...args: never[]) => unknown,
) => ({
  provide,
  useValue: {},
});

@Module({
  controllers: [
    KycController,
    CompanyCheckController,
    InvestorsController,
    CustomersController,
    CustomerOwnershipController,
    CustomerDocumentsController,
    AppController,
    HealthController,
    AuthenticationController,
    PasswordController,
    MfaController,
    SessionsController,
    UsersController,
    ImpersonationController,
  ],
  providers: [
    inertProvider(KycService),
    inertProvider(CompanyCheckService),
    inertProvider(InvestorsService),
    inertProvider(CustomersService),
    inertProvider(CustomerOwnershipService),
    inertProvider(CustomerDocumentsService),
    inertProvider(AuditContextFactory),
    inertProvider(AppService),
    inertProvider(DataSource),
    inertProvider(AuthenticationService),
    inertProvider(AuthCookieService),
    inertProvider(MfaService),
    inertProvider(SessionsService),
    inertProvider(UserAdministrationService),
    inertProvider(UsersService),
    inertProvider(ImpersonationService),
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
