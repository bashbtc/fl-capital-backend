import { APPLICATION_ENVIRONMENT_KEYS } from '../../src/config/configuration.keys.js';

interface CanRequirement {
  policy: { name?: string };
  ability: string;
}

interface ApplicationRoute {
  label: string;
  public: boolean;
  requirements: CanRequirement[];
}

describe('route access contract', () => {
  let routes: ApplicationRoute[];

  beforeAll(async () => {
    const originalEnvironment = new Map(
      APPLICATION_ENVIRONMENT_KEYS.map((key) => [key, process.env[key]]),
    );
    process.env.DATABASE_URL =
      'postgresql://contract:contract@127.0.0.1:5432/contract';

    try {
      const { AppModule } = await import('../../src/app.module.js');
      routes = await applicationRoutes(AppModule);
    } finally {
      for (const [key, value] of originalEnvironment) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });

  it('keeps every routed handler public or explicitly authorized', () => {
    const undeclared = routes
      .filter((route) => !route.public && route.requirements.length === 0)
      .map((route) => route.label);

    expect(undeclared).toEqual([]);
  });

  it('limits enrollment-only abilities to the reviewed allowlist', () => {
    expect(
      routesWithAbility(routes, 'SessionPolicy', 'sessionIdentity'),
    ).toEqual(['AuthenticationController.current']);
    expect(routesWithAbility(routes, 'SessionPolicy', 'mfaEnrollment')).toEqual(
      ['MfaController.confirm', 'MfaController.enroll'],
    );
  });

  it('declares each user-administration operation explicitly', () => {
    expect(
      routesWithAbility(routes, 'UserAdministrationPolicy', 'provision'),
    ).toEqual(['UsersController.create']);
    expect(
      routesWithAbility(routes, 'UserAdministrationPolicy', 'resetPassword'),
    ).toEqual(['UsersController.resetPassword']);
    expect(
      routesWithAbility(routes, 'UserAdministrationPolicy', 'resetMfa'),
    ).toEqual(['UsersController.resetMfa']);
  });

  it('keeps the public authentication bootstrap surface explicit', () => {
    expect(
      routes
        .filter((route) => route.public)
        .map((route) => route.label)
        .sort(),
    ).toEqual([
      'AppController.getHello',
      'AuthenticationController.refresh',
      'AuthenticationController.signIn',
      'AuthenticationController.signOut',
      'HealthController.getReadiness',
      'PasswordController.complete',
    ]);
  });
});

function routesWithAbility(
  routes: ApplicationRoute[],
  policy: string,
  ability: string,
): string[] {
  return routes
    .filter((route) =>
      route.requirements.some(
        (requirement) =>
          requirement.policy.name === policy && requirement.ability === ability,
      ),
    )
    .map((route) => route.label)
    .sort();
}

async function applicationRoutes(
  rootModule: Function,
): Promise<ApplicationRoute[]> {
  const controllers = await collectControllers(rootModule);
  return controllers.flatMap((controller) => {
    const classRequirements = requirements(controller);
    return Object.getOwnPropertyNames(controller.prototype)
      .filter((name) => name !== 'constructor')
      .flatMap((name) => {
        const handler = Object.getOwnPropertyDescriptor(
          controller.prototype,
          name,
        )?.value as object | undefined;
        if (!handler || !Reflect.hasMetadata('path', handler)) {
          return [];
        }
        return [
          {
            label: `${controller.name}.${name}`,
            public:
              Reflect.getMetadata(
                Symbol.for('@nestjs/authentication:public'),
                handler,
              ) === true,
            requirements: [...classRequirements, ...requirements(handler)],
          },
        ];
      });
  });
}

function requirements(host: object): CanRequirement[] {
  return (
    (Reflect.getMetadata('authorization:can', host) as
      CanRequirement[] | undefined) ?? []
  );
}

async function collectControllers(rootModule: Function): Promise<Function[]> {
  const visited = new Set<Function>();
  const controllers = new Set<Function>();

  async function visit(moduleValue: unknown): Promise<void> {
    const moduleType = await moduleClass(moduleValue);
    if (!moduleType || visited.has(moduleType)) {
      return;
    }
    visited.add(moduleType);

    for (const controller of (Reflect.getMetadata('controllers', moduleType) as
      Function[] | undefined) ?? []) {
      controllers.add(controller);
    }
    for (const imported of (Reflect.getMetadata('imports', moduleType) as
      unknown[] | undefined) ?? []) {
      await visit(imported);
    }
  }

  await visit(rootModule);
  return [...controllers];
}

async function moduleClass(value: unknown): Promise<Function | null> {
  if (value instanceof Promise) {
    return moduleClass(await value);
  }
  if (typeof value === 'function') {
    return value;
  }
  if (value && typeof value === 'object' && 'module' in value) {
    return moduleClass(value.module);
  }
  if (value && typeof value === 'object' && 'forwardRef' in value) {
    const forwardRef = value.forwardRef;
    return typeof forwardRef === 'function' ? moduleClass(forwardRef()) : null;
  }
  return null;
}
