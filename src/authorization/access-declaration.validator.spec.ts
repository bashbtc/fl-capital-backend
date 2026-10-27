import { Controller, Get } from '@nestjs/common';
import { Authenticate, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { AuthorizationModule } from '@nestjs/authorization';
import { Test } from '@nestjs/testing';
import { AccessControlModule } from './access-control.module.js';
import { AccessDeclarationValidator } from './access-declaration.validator.js';
import { SessionPolicy } from './policy/session.policy.js';

describe('AccessDeclarationValidator', () => {
  it('rejects a routed handler without an access declaration', async () => {
    @Controller('undeclared')
    class UndeclaredController {
      @Get()
      endpoint(): void {}
    }

    const module = await Test.createTestingModule({
      imports: [AccessControlModule],
      controllers: [UndeclaredController],
    }).compile();
    const app = module.createNestApplication();

    try {
      await expect(app.init()).rejects.toThrow(
        'Missing access declaration: UndeclaredController.endpoint',
      );
    } finally {
      await app.close();
    }
  });

  it('accepts public, method policy, and inherited policy declarations', async () => {
    @Can(SessionPolicy, 'authenticated')
    @Controller('declared')
    class DeclaredController {
      @Get('inherited')
      inherited(): void {}

      @Public()
      @Get('public')
      publicEndpoint(): void {}

      @Can(SessionPolicy, 'sessionIdentity')
      @Get('identity')
      identity(): void {}

      helper(): void {}
    }

    const module = await Test.createTestingModule({
      imports: [AccessControlModule],
      controllers: [DeclaredController],
    }).compile();
    const app = module.createNestApplication();

    try {
      await expect(app.init()).resolves.toBe(app);
    } finally {
      await app.close();
    }
  });

  it('accepts explicit authentication under an inherited policy', async () => {
    @Can(SessionPolicy, 'authenticated')
    @Controller('authenticated')
    class AuthenticatedController {
      @Authenticate()
      @Get()
      endpoint(): void {}
    }

    const module = await Test.createTestingModule({
      imports: [AccessControlModule],
      controllers: [AuthenticatedController],
    }).compile();
    const app = module.createNestApplication();

    try {
      await expect(app.init()).resolves.toBe(app);
    } finally {
      await app.close();
    }
  });

  it('ignores discovery wrappers without a controller type', () => {
    const scanner = { getAllMethodNames: vi.fn() };
    const validator = new AccessDeclarationValidator(
      { getControllers: () => [{ metatype: undefined }] } as never,
      scanner as never,
    );

    expect(() => validator.onApplicationBootstrap()).not.toThrow();
    expect(scanner.getAllMethodNames).not.toHaveBeenCalled();
  });

  it('rejects a declared policy ability that does not exist', async () => {
    @Controller('invalid')
    class InvalidController {
      @Can(SessionPolicy, 'typo' as never)
      @Get()
      endpoint(): void {}
    }

    const module = await Test.createTestingModule({
      imports: [AccessControlModule, AuthorizationModule.forRoot()],
      controllers: [InvalidController],
    }).compile();
    const app = module.createNestApplication();

    try {
      await expect(app.init()).rejects.toThrow(
        "SessionPolicy has no ability 'typo'",
      );
    } finally {
      await app.close();
    }
  });
});
