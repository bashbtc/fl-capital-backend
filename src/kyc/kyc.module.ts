import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { AccessControlModule } from '../authorization/access-control.module.js';
import { KycController } from './controller/kyc.controller.js';
import { KycService } from './service/kyc.service.js';
import { KycRepository } from './repository/kyc.repository.js';
import { BeorgClient } from './provider/beorg.client.js';

@Module({
  imports: [CustomersModule, DocumentsModule, AccessControlModule],
  controllers: [KycController],
  providers: [KycService, KycRepository, BeorgClient],
  exports: [KycService],
})
export class KycModule {}
