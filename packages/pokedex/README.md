# How to Start

---

```
nvm use
pnpm install
pnpm run start
```

The Vite app runs at http://localhost:3001/pokedex/

---

Add git message template
`git config commit.template ./gitmessage`

to add default git commit message template in case if project has connection to
Jira - it should have Jira ticket number inside commit to create jira cross
reporting (should be also enabled on Jira side)

## to run cypress

- `pnpm run test:cy:open` - in desktop mode
- `pnpm run test:cy` in terminal view

## to run documentation

- `pnpm docs` it will generate the docs to docs/generated folder

## Technologies

- [ ] General:
  - [x] added to pnpm
  - [x] TypeScript : Typescript: move jsconfig to tsconfig
  - [x] Add modules aliases
  - [x] Documentation:
    - [x] ADd documents folder
    - [x] Doc - how to start
    - [x] Doc - how it works with architectural diagram
    - [x] add structure description readme
    - [x] Added troubleshooting doc
    - [x] Add TypeDoc
- [x] Testing:
  - [x] Storybook:
  - [x] Cypress
    - [x] lighthouse and a11y review
    - [x] Visual Regression Testing
    - [x] unit tests
- [x] DevOps and EngExcellence:
  - [x] DotFiles:
    - [x] add .nvmrc with version
    - [x] Add .npmrc
  - [x] Linters:
    - [x] Move linter configs to separate files
    - [x] Add Eslint, Prettier
    - [x] Add Husky
  - [x] Git Commit template
  - [x] Git PR template
  - [x] Git auto PR deployment
- [ ] Proposals and recommendations for future
  - [ ] Add Progressive Web Application support (Workbox)
  - [ ] Change JSON-SERVER to Mirage.js with content generator
  - [ ] `pnpm exec`.Refactor start script . move to web pack (as
        development standard)
  - [ ] export vscode configs extensions and settings
