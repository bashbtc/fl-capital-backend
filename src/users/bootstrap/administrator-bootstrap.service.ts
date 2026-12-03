import { UserError } from '../users.errors.js';
import { Inject, Injectable } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { AuditWriter } from '../../audit/service/audit-writer.service.js';
import {
  authConfig,
  type RegisteredAuthConfig,
} from '../../auth/auth.config.js';
import { PasswordHasherService } from '../../auth/service/password-hasher.service.js';
import { UserAdministrationRepository } from '../repository/user-administration.repository.js';
import {
  normalizeEmail,
  type TemporaryPasswordResult,
} from '../service/users.service.js';

@Injectable()
export class AdministratorBootstrapService {
  constructor(
    private readonly repository: UserAdministrationRepository,
    private readonly passwords: PasswordHasherService,
    @Inject(authConfig.KEY) private readonly config: RegisteredAuthConfig,
    private readonly audit: AuditWriter,
    private readonly contexts: AuditContextFactory,
  ) {}

  async reissuePendingPassword(
    email: string,
  ): Promise<TemporaryPasswordResult> {
    const temporaryPassword = randomBytes(24).toString('base64url');
    const passwordHash = await this.passwords.hash(temporaryPassword);
    const context = this.contexts.fromService(
      'administrator-bootstrap-cli',
      randomUUID(),
    );
    return this.repository.withTransaction(async (manager) => {
      const user = await this.repository.lockBootstrapUser(
        manager,
        normalizeEmail(email),
      );
      if (
        !user ||
        user.role.code !== 'administrator' ||
        user.status !== 'active' ||
        !user.mustChangePassword ||
        user.lastSignedInAt !== null ||
        (await this.repository.hasBootstrapAuthenticationHistory(
          manager,
          user.userId,
        ))
      ) {
        throw new UserError('administrator_recovery_unavailable');
      }
      const expiresAt = new Date(
        Date.now() + this.config.temporaryPasswordSeconds * 1000,
      );
      await this.repository.replaceWithTemporaryPassword(
        manager,
        user,
        passwordHash,
        expiresAt,
      );
      await this.audit.append(
        {
          action: 'user.password_reset',
          payloadVersion: 1,
          resourceId: String(user.userId),
          reason: 'Reissue unused administrator bootstrap password',
          details: {},
        },
        context,
        manager,
      );
      return { user, temporaryPassword };
    });
  }
}
