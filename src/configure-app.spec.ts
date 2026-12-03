import { configureApp } from './configure-app.js';

describe('configureApp', () => {
  it('applies typed CORS, CSRF, proxy, headers, and validation settings', () => {
    const express = { set: vi.fn() };
    const config = {
      nodeEnvironment: 'test',
      port: 3000,
      logLevel: 'info',
      apiDocsEnabled: false,
      frontendOrigins: ['http://localhost:5173'],
      trustProxy: 'loopback, linklocal',
      defaultRateLimitPerMinute: 120,
    };
    const app = {
      get: vi.fn().mockReturnValue(config),
      getHttpAdapter: vi.fn().mockReturnValue({
        getInstance: () => express,
      }),
      enableCors: vi.fn(),
      enableCsrfProtection: vi.fn(),
      useSecurityHeaders: vi.fn(),
      use: vi.fn(),
      useGlobalPipes: vi.fn(),
      useGlobalFilters: vi.fn(),
    };

    configureApp(app as never);

    expect(express.set).toHaveBeenCalledWith(
      'trust proxy',
      'loopback, linklocal',
    );
    expect(app.enableCors).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: ['http://localhost:5173'],
        credentials: true,
        allowedHeaders: ['Content-Type', 'X-Impersonation-Context'],
      }),
    );
    expect(app.enableCsrfProtection).toHaveBeenCalledWith({
      trustedOrigins: ['http://localhost:5173'],
    });
    expect(app.useSecurityHeaders).toHaveBeenCalledWith({
      contentSecurityPolicy: {
        directives: { upgradeInsecureRequests: null },
      },
    });
    expect(app.useGlobalPipes).toHaveBeenCalledOnce();
    expect(app.useGlobalFilters).toHaveBeenCalledOnce();
  });
});
