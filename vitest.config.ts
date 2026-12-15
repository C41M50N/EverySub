import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';

import viteConfig from './vite.config.ts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      projects: [
        {
          extends: true,
          test: {
            name: 'unit',
            include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
            exclude: [...configDefaults.exclude, 'src/**/*.db.test.ts'],
          },
        },
        {
          extends: true,
          test: {
            name: 'db',
            include: ['src/**/*.db.test.ts'],
            globalSetup: ['src/test/db-global-setup.ts'],
            setupFiles: ['src/test/db-setup.ts'],
            // Each test truncates all tables and scheduled jobs process every user.
            fileParallelism: false,
          },
        },
      ],
    },
  }),
);
