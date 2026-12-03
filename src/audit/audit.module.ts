import { Module, type DynamicModule } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditEventEntity } from './entity/audit-event.entity.js';
import { AuditEventRegistry } from './audit-event.registry.js';
import { AUDIT_DEFINITIONS, type AuditEventDefinition } from './audit.types.js';
import { AuditRepository } from './repository/audit.repository.js';
import { AuditContextFactory } from './service/audit-context.factory.js';
import { AuditWriter } from './service/audit-writer.service.js';

@Module({})
export class AuditModule {
  static register(definitions: readonly AuditEventDefinition[]): DynamicModule {
    return {
      module: AuditModule,
      global: true,
      imports: [TypeOrmModule.forFeature([AuditEventEntity])],
      providers: [
        { provide: AUDIT_DEFINITIONS, useValue: definitions },
        AuditEventRegistry,
        AuditRepository,
        AuditContextFactory,
        AuditWriter,
      ],
      exports: [AuditWriter, AuditContextFactory],
    };
  }
}
