# chill6homepage

This project was created with [Better-T-Stack](https://github.com/AmanVarshney01/create-better-t-stack), a modern TypeScript stack that combines React, TanStack Router, and more.

## Features

- **TypeScript** - For type safety and improved developer experience
- **TanStack Router** - File-based routing with full type safety
- **TailwindCSS** - Utility-first CSS for rapid UI development
- **shadcn/ui** - Reusable UI components
- **Biome** - Linting and formatting
- **PWA** - Progressive Web App support
- **Tauri** - Build native desktop applications

## Getting Started

First, install the dependencies:

```bash
bun install
```


Then, run the development server:

```bash
bun dev
```

Open [http://localhost:3001](http://localhost:3001) in your browser to see the web application.

## Lounge

`/lounge` is the customizable 3D island, built from `apps/web/lounge.html` and
`apps/web/src/lounge/` as a native Vite page alongside the React application.
Use click/tap or WASD/arrow keys to walk, drag to orbit, and click the avatar to open
the existing private Journal. The in-game settings include gender, appearance,
island atmosphere, and full-scene JSON import/export.

Configuration and the last avatar position are saved only in the current browser
(`chill6-lounge-config-v2`); there is no account synchronization. The default scene
and movement parameters live in `src/lounge/lounge.config.json`.

Run `bun run build` and `bun run check-types` from the repository root. The build
includes both HTML entries; `scripts/pages.mjs` preserves the Lounge entry while
adding its canonical metadata and sitemap entry. Deployment remains `bun run deploy`
to the existing `gh-pages` branch. Journal API deployment is separate and unchanged.


## Environment Configuration

This project supports multiple environments (development, staging, production) with different configurations. See [ENVIRONMENT_SETUP.md](./ENVIRONMENT_SETUP.md) for detailed setup instructions.

Quick environment setup:
- Development: `bun run dev:env`
- Build for staging: `bun run build:staging`
- Build for production: `bun run build:production`







## Project Structure

```
chill6homepage/
├── apps/
│   ├── web/         # Frontend application (React + TanStack Router)
```

## Available Scripts

- `bun dev`: Start all applications in development mode
- `bun build`: Build all applications
- `bun dev:web`: Start only the web application
- `bun check-types`: Check TypeScript types across all apps
- `bun check`: Run Biome formatting and linting
- `cd apps/web && bun generate-pwa-assets`: Generate PWA assets
- `cd apps/web && bun desktop:dev`: Start Tauri desktop app in development
- `cd apps/web && bun desktop:build`: Build Tauri desktop app

## Features

- [ ] Offline Ready
- [x] Shopping cart
- [x] Shareable cart
- [x] Send order to WhatsApp admin
- [ ] Order e2e via web
- [ ] Check order status from website (require login)
- [ ] QRIS payment via web
- [ ] Bank payment via web
- [x] Dedicated 3rd party order page (PremPage)
- [x] 3rd party shopping cart
- [x] Order T&C
- [ ] Payment history (require login)
- [ ] Membership discount (require login)
- [x] Event calendar
- [ ] Blog platform
- [ ] Update product availability via telegram bot
