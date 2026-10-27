import { NestFactory } from '@nestjs/core';
import { AdministratorBootstrapModule } from './administrator-bootstrap.module.js';
import { UsersService } from '../service/users.service.js';

async function createAdministrator(): Promise<void> {
  const email = process.argv[2];

  if (!email) {
    throw new Error('Usage: npm run admin:create -- administrator@example.com');
  }

  const app = await NestFactory.createApplicationContext(
    AdministratorBootstrapModule,
    { logger: ['error'] },
  );

  try {
    const result = await app
      .get(UsersService)
      .provision(email, 'administrator');
    process.stdout.write(
      [
        `Administrator ${result.user.email} created.`,
        `Temporary password: ${result.temporaryPassword}`,
        `Expires at: ${result.user.temporaryPasswordExpiresAt?.toISOString()}`,
        'The password is shown once. Complete the forced password change before signing in.',
      ].join('\n') + '\n',
    );
  } finally {
    await app.close();
  }
}

await createAdministrator();
