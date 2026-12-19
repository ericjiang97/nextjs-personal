# Eric's Personal Website

This is my new site, you can find this at [https://www.ericjiang.dev](https://www.ericjiang.dev).

It is built with TailwindCSS and NextJS

## Getting Started

To get start developing locally, simply run:

```
yarn
```

or if you are using npm

```
npm install
```

### Running Locally

```
yarn dev
```

```
npm run dev
```

### Testing

Unit and component tests use [Vitest](https://vitest.dev/) and Testing Library (`tests/`). End-to-end tests use [Playwright](https://playwright.dev/) (`e2e/`) against an isolated local photo store under `e2e/.tmp/` (never modifying `.photos-data/`).

```
# Unit & component tests
npm test
npm run test:watch
npm run test:coverage

# End-to-end tests (install Chromium once with `npx playwright install chromium`)
npm run test:e2e
npm run test:e2e:ui
```

### LICENSE

This repo is licensed under `MIT`