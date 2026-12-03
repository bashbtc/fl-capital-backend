import { NestFactory } from '@nestjs/core';
import { safeErrorDetails } from '../../errors/application-error.js';
import { AdministratorBootstrapModule } from './administrator-bootstrap.module.js';
import { UsersService } from '../service/users.service.js';
import { AdministratorBootstrapService } from './administrator-bootstrap.service.js';

const COMMAND_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  administrator_recovery_unavailable:
    'Recovery is only available for an active pending administrator with no sign-in or MFA history.',
  user_email_reserved: 'A user with this email already exists.',
  user_role_not_found: 'The administrator role is unavailable.',
};

async function createAdministrator(): Promise<void> {
  const args = process.argv.slice(2);
  const reissue = args[0] === '--reissue-pending';
  const [email, firstName, middleName, lastName] = reissue
    ? args.slice(1)
    : args;

  if (
    !email ||
    email.startsWith('--') ||
    (reissue ? args.length !== 2 : args.length !== 4) ||
    (!reissue && (!firstName || !middleName || !lastName))
  ) {
    throw new Error(
      'Usage: npm run admin:create -- administrator@example.com First Middle Last\n' +
        'Recovery: npm run admin:create -- --reissue-pending administrator@example.com',
    );
  }

  const app = await NestFactory.createApplicationContext(
    AdministratorBootstrapModule,
    { logger: ['error'] },
  );

  try {
    const result = reissue
      ? await app
          .get(AdministratorBootstrapService)
          .reissuePendingPassword(email)
      : await app.get(UsersService).provision(email, 'administrator', {
          firstName: firstName!,
          middleName: middleName!,
          lastName: lastName!,
        });
    const output =
      [
        reissue
          ? `Temporary password for administrator ${result.user.email} reissued.`
          : `Administrator ${result.user.email} created.`,
        `Temporary password: ${result.temporaryPassword}`,
        `Expires at: ${result.user.temporaryPasswordExpiresAt?.toISOString()}`,
        'The password is shown once. Complete the forced password change before signing in.',
      ].join('\n') + '\n';
    await new Promise<void>((resolve, reject) => {
      process.stdout.write(output, (error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  } catch (error) {
    // Database errors can carry SQL parameters, including credential hashes.
    const { errorCode } = safeErrorDetails(error);
    const message = Object.hasOwn(COMMAND_ERROR_MESSAGES, errorCode)
      ? COMMAND_ERROR_MESSAGES[errorCode]
      : 'Administrator command failed; no credential is retained.';
    throw new Error(`${message} (${errorCode})`);
  } finally {
    await app.close();
  }
}

await createAdministrator();
