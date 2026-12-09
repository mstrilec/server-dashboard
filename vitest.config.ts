import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['{apps,packages}/*/test/**/*.test.{ts,tsx}'],
          exclude: ['apps/web/**', '**/node_modules/**'],
        },
      },
      'apps/web',
    ],
  },
});
