import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { AccessControlModule } from '../authorization/access-control.module.js';
import { DocumentRepository } from './repository/document.repository.js';
import { DocumentStorageService } from './service/document-storage.service.js';
import { CustomerDocumentsService } from './service/customer-documents.service.js';
import { DocumentReconciliationService } from './service/document-reconciliation.service.js';
import { CustomerDocumentsController } from './controller/customer-documents.controller.js';

@Module({
  imports: [CustomersModule, AccessControlModule],
  controllers: [CustomerDocumentsController],
  providers: [
    DocumentRepository,
    DocumentStorageService,
    CustomerDocumentsService,
    DocumentReconciliationService,
  ],
  exports: [DocumentRepository, DocumentStorageService],
})
export class DocumentsModule {}
