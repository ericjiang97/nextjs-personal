import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    exclude: ['node_modules', '.next', 'e2e'],
    setupFiles: ['./tests/setup.ts'],
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      include: [
        'lib/photos/**/*.ts',
        'utils/**/*.ts',
        'components/places/normalize.ts',
        'components/photos/**/*.{ts,tsx}',
        'sanity/plugins/photoManager/**/*.{ts,tsx}',
        'app/api/places/search/route.ts',
        'app/api/photos/admin/**/*.ts',
        'app/photos/**/route.ts',
      ],
      exclude: ['**/*.d.ts', '**/types.ts'],
    },
  },
})
