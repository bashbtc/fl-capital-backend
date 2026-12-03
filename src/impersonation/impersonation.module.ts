import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccessControlModule } from '../authorization/access-control.module.js';
import { ImpersonationController } from './controller/impersonation.controller.js';
import { ImpersonationSessionEntity } from './entity/impersonation-session.entity.js';
import { ImpersonationRepository } from './repository/impersonation.repository.js';
import { ImpersonationService } from './service/impersonation.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([ImpersonationSessionEntity]),
    AccessControlModule,
  ],
  controllers: [ImpersonationController],
  providers: [ImpersonationRepository, ImpersonationService],
  exports: [ImpersonationService],
})
export class ImpersonationModule {}
