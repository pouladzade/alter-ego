# References

Specification established 2026-12-12; reviewed 2026-12-13.

Primary sources for dependency and technology claims. Status meanings:

- **Verified 2026-12-13** — the URL responded successfully during this review.
  This confirms the source exists and is reachable, not that every capability
  claim in this specification is true; capability claims remain validation
  gates ([12](12-roadmap-validation.md)).
- **Verification target** — to verify before relying on the claim.

| Topic                | URL                                                                                      | Use                                                                                      | Status                               |
| -------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------ |
| TypeScript           | https://www.typescriptlang.org/                                                          | Application language                                                                     | Verified 2026-12-13                  |
| TS compiler options  | https://www.typescriptlang.org/tsconfig/                                                 | `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride` semantics | Verified 2026-12-13                  |
| Node.js releases     | https://nodejs.org/en/about/previous-releases                                            | Supported LTS selection                                                                  | Verified 2026-12-13                  |
| NestJS               | https://nestjs.com/                                                                      | Backend framework                                                                        | Verified 2026-12-13                  |
| React                | https://react.dev/                                                                       | UI library                                                                               | Verified 2026-12-13                  |
| Vite                 | https://vite.dev/                                                                        | Frontend build                                                                           | Verified 2026-12-13                  |
| pnpm                 | https://pnpm.io/                                                                         | Workspace tooling proposal                                                               | Verified 2026-12-13                  |
| ESLint               | https://eslint.org/                                                                      | Flat config linting                                                                      | Verified 2026-12-13                  |
| typescript-eslint    | https://typescript-eslint.io/                                                            | Typed lint rules                                                                         | Verified 2026-12-13                  |
| Prettier             | https://prettier.io/                                                                     | Formatting                                                                               | Verified 2026-12-13                  |
| Husky                | https://typicode.github.io/husky/                                                        | Git hooks                                                                                | Verified 2026-12-13                  |
| lint-staged          | https://github.com/lint-staged/lint-staged                                               | Pre-commit scope                                                                         | Verified 2026-12-13                  |
| Conventional Commits | https://www.conventionalcommits.org/                                                     | Commit message convention                                                                | Verified 2026-12-13                  |
| Vitest               | https://vitest.dev/                                                                      | Unit/domain tests                                                                        | Verified 2026-12-13                  |
| Playwright           | https://playwright.dev/                                                                  | UI/e2e and browser automation proposal                                                   | Verified 2026-12-13                  |
| SQLite               | https://www.sqlite.org/                                                                  | Canonical database                                                                       | Verified 2026-12-13                  |
| SQLite FTS5          | https://www.sqlite.org/fts5.html                                                         | Keyword search projection                                                                | Verified 2026-12-13                  |
| SQLite foreign keys  | https://www.sqlite.org/foreignkeys.html                                                  | FK enforcement                                                                           | Verified 2026-12-13                  |
| SQLite WAL           | https://www.sqlite.org/wal.html                                                          | Concurrency mode                                                                         | Verified 2026-12-13                  |
| sqlite-vec           | https://github.com/asg017/sqlite-vec                                                     | Vector search extension candidate                                                        | Verified 2026-12-13 (spike required) |
| Prisma               | https://www.prisma.io/                                                                   | ORM prior candidate, not finalized                                                       | Verified 2026-12-13                  |
| Argon2 (RFC 9106)    | https://www.rfc-editor.org/rfc/rfc9106                                                   | Passphrase key derivation proposal                                                       | Verified 2026-12-13                  |
| ISO 4217             | https://www.six-group.com/en/products-services/financial-information/data-standards.html | Currency codes (SIX Group is the ISO 4217 maintenance agency)                            | Verified 2026-12-13                  |
| ULID spec            | https://github.com/ulid/spec                                                             | Identifier format                                                                        | Verified 2026-12-13                  |

## Rules

- No reference here implies a version choice; versions are pinned during
  foundations ([10](10-engineering.md)).
- Capability claims (provider adapter features, vector extension portability,
  browser feasibility) are re-verified in their spikes, not inherited from
  this list.
- No dates or facts beyond what was observed during this review are claimed.
