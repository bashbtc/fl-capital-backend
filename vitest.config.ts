import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts', 'scripts/**/*.spec.ts'],
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      include: ['src/**/*.ts'],
      exclude: [
        'src/main.ts',
        'src/instrumentation.ts',
        'src/**/*.module.ts',
        'src/**/*.entity.ts',
        'src/**/*.types.ts',
        'src/auth/auth.types.ts',
        'src/**/dto/**/*.ts',
        'src/database/data-source.ts',
        'src/database/migrations/**/*.ts',
        'src/users/bootstrap/**/*.ts',
        // SQL and transaction behavior is measured by the PostgreSQL suites,
        // where mocking a query builder would only manufacture line coverage.
        'src/**/repository/**/*.ts',
      ],
      thresholds: {
        statements: 80,
        branches: 70,
        functions: 80,
        lines: 80,
      },
    },
  },
});
