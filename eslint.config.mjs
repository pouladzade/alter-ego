import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      // Worker checkouts (docs/23) are whole copies of the repository.
      '.worktrees/**',
      '**/dist/**',
      '**/coverage/**',
      'tools/**',
      'apps/desktop/pages/**',
      '.husky/**',
      '**/*.config.mjs',
      '**/*.config.ts',
      '**/*.config.mts',
      '**/vite.config.ts',
      '**/vitest.config.mts',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
);
