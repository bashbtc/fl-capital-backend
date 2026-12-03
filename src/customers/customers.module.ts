import { CustomerOwnershipController } from './controller/customer-ownership.controller.js';
import { CustomerOwnershipService } from './service/customer-ownership.service.js';
import { CustomerOwnershipRepository } from './repository/customer-ownership.repository.js';
import { CustomerHistoryService } from './service/customer-history.service.js';
import { Module } from '@nestjs/common';
import { CustomersController } from './controller/customers.controller.js';
import { CustomersService } from './service/customers.service.js';
import { CustomerPrivacyService } from './service/customer-privacy.service.js';
import { CustomerRepository } from './repository/customer.repository.js';
import { AccessControlModule } from '../authorization/access-control.module.js';

@Module({
  imports: [AccessControlModule],
  controllers: [CustomersController, CustomerOwnershipController],
  providers: [
    CustomerHistoryService,
    CustomerOwnershipService,
    CustomerOwnershipRepository,
    CustomersService,
    CustomerPrivacyService,
    CustomerRepository,
  ],
  exports: [CustomersService, CustomerPrivacyService, CustomerRepository],
})
export class CustomersModule {}
