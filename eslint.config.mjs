import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'
import eslintConfigPrettier from 'eslint-config-prettier/flat'

const eslintConfig = [
  {
    ignores: [
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'e2e/.tmp/**',
    ],
  },
  ...nextCoreWebVitals,
  eslintConfigPrettier,
]

export default eslintConfig
