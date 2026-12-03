import {
  Injectable,
  Logger,
  type OnModuleInit,
  type OnModuleDestroy,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { DocumentRepository } from '../repository/document.repository.js';
import { CustomerDocumentsService } from './customer-documents.service.js';

@Injectable()
export class DocumentReconciliationService
  implements OnModuleInit, OnModuleDestroy
{
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  private readonly logger = new Logger(DocumentReconciliationService.name);
  constructor(
    private readonly repository: DocumentRepository,
    private readonly documents: CustomerDocumentsService,
    private readonly context: AuditContextFactory,
  ) {}
  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.reconcile();
    }, 300000);
    this.timer.unref();
  }
  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
  async reconcile(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const file of await this.repository.pendingFiles()) {
        try {
          await this.repository.recordPendingAttempt(file.documentFileId);
          await this.documents.finalize(
            file.customerId,
            file.documentFileId,
            this.context.fromSystem('document-reconciliation', randomUUID()),
          );
        } catch {
          this.logger.warn(
            'A pending document could not be reconciled; its contents remain private.',
          );
        }
      }
    } catch {
      this.logger.warn('Document reconciliation is temporarily unavailable.');
    } finally {
      this.running = false;
    }
  }
}
