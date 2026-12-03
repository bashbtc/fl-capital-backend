import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { AccessControlModule } from '../authorization/access-control.module.js';
import { InvestorsController } from './controller/investors.controller.js';
import { InvestorsService } from './service/investors.service.js';
import { InvestorRepository } from './repository/investor.repository.js';
@Module({
  imports: [CustomersModule, DocumentsModule, AccessControlModule],
  controllers: [InvestorsController],
  providers: [InvestorsService, InvestorRepository],
})
export class InvestorsModule {}
