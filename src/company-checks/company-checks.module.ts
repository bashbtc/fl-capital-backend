import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { AccessControlModule } from '../authorization/access-control.module.js';
import { CompanyCheckController } from './controller/company-check.controller.js';
import { CompanyCheckRepository } from './repository/company-check.repository.js';
import { CompanyCheckService } from './service/company-check.service.js';
import { CompanyCheckWorkerService } from './service/company-check-worker.service.js';
import { FocusClient } from './provider/focus.client.js';

@Module({
  imports: [CustomersModule, AccessControlModule],
  controllers: [CompanyCheckController],
  providers: [
    CompanyCheckRepository,
    CompanyCheckService,
    CompanyCheckWorkerService,
    FocusClient,
  ],
})
export class CompanyChecksModule {}
