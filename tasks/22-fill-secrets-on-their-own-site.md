# 22. A saved login is filled in only on its own site

Phase 4, slice 2, the part still open ([docs/26](../docs/26-file-system.md), "The vault" and "What the AI
model may see"). Builds on [20](20-passwords-and-secrets.md): secrets are sealed in `vault_secret` and
opened by `SecretsService` while the vault is open.

## Goal

The browser agent can log in with a saved password, and the model never sees the value:

1. The model writes a placeholder, the app puts the real value in just before the browser types it.
2. Only on the secret's own site. Anywhere else the step is refused.
3. Whatever the model reads back afterwards has the value masked.

## Placeholders

| Placeholder                 | Becomes                        |
| --------------------------- | ------------------------------ |
| `{{secret:NAME}}`           | the secret (password) of NAME  |
| `{{secret:NAME\|username}}` | the user name of NAME (if any) |

`NAME` is the entry's name, matched case-insensitively and exactly. Placeholders are expanded only in
`browser_type` (`text`) and `browser_fill_form` (each field's `value`). In every other tool input
(navigate, click, select, Read, Grep, the report tool, `ask_master`) a placeholder is refused with a plain
sentence; it is never expanded there.

## The check before typing (in `BrowserGate.before`, PreToolUse)

All must hold, otherwise the step is refused (`allow: false`) with the sentence in brackets:

1. The vault is open ("The vault is locked. Your Master opens it under Settings, Passwords and secrets.").
2. An entry with that name exists and has a site ("There is no saved login called NAME for a site.").
3. The open page is `https:` and its host is the site's host or a subdomain of it. The site is stored as
   written (`https://accounts.example.com/login` or `example.com`): take its host, lower-case, drop a
   leading `www.`; the page host matches when it equals that host or ends with `.` + that host
   ("NAME belongs to SITE, not to this page.").
4. The target element is a text field the gate already lets the agent type into, and not a search box
   (reuse `withElement`, `mayEnter`, `isSearch`).
5. The value is at least 6 characters (a user name: at least 3). Shorter values cannot be masked safely
   ("This value is too short to hide; your Master types it.").

When it holds, the verdict carries `input` with the placeholder replaced by the value; `gateHooks` already
returns it as `updatedInput`. The rest of the gate's checks on the text (planned text, final button
rules) see the placeholder, never the value.

## Masking (PostToolUse)

- The gate keeps the values it filled in this session, in memory only, with their names.
- For every tool output (string, or MCP content array with `text` items, or an object holding them),
  replace each filled value with its placeholder. Also match the value with all whitespace removed from
  both sides, so a reformatted value is caught. Return it as `updatedToolOutput` from the PostToolUse hook
  (supported by the SDK in use, `sdk.d.ts`; it works for MCP tools and for `Read`).
- After the first fill in a session, `Grep` on page files is refused ("Read the page file instead.");
  a match count would leak the value.
- The runner records tool results in the event log. Mask them there too with the same masker, as a
  second line of defence, before `recordEvent`.
- No screenshot tool is allowed today; keep it that way.

## What the model is told (`buildTaskPrompt`)

When there are entries whose site matches one of the task's sites (`brief.sites`) or the task's link
host, add one part:

> Saved logins you may use, each only on its own site: NAME (site), … Type `{{secret:NAME|username}}`
> for the user name and `{{secret:NAME}}` for the password; the app fills them in. You never see or say
> the values. If the vault is locked, report that the vault must be opened.

Names and sites are readable while the vault is locked; list them anyway.

## Record of each use

Each fill writes an audit row `secrets.fill` (decision allow, target the secret id, reason
`NAME on HOST for task ID`) and a status event in the task's timeline: "Filled the saved login NAME on
HOST." Never the value. A refused fill writes `secrets.fill` with decision `deny` and the reason.

## Wiring

- The runner gives the session factory a small interface, not the whole service:
  `secretsForTask: { names(): {name, site}[]; isOpen(): boolean; valueOf(name, part): string | null; recordFill(...) }`,
  built from `SecretsService` (add the narrow methods there; `valueOf` requires the vault open and
  audits). Watch Nest module cycles (Auth already uses Secrets).
- `BrowserGate` gets it through its constructor and owns the placeholder parsing, the checks and the
  masker. Keep the parsing and host matching as small pure functions in their own file
  (`apps/api/src/agent/browser-gate/secret-fill.ts`).

## Tests (vitest, no real browser, no real accounts)

- Host matching: same host, subdomain, `www.`, other host, look-alike (`example.com.evil.io`,
  `evilexample.com`), `http:` page.
- Placeholder parsing: both forms, unknown name, placeholder in a refused tool.
- Gate: filled on its site (verdict input has the value), refused on another site, refused while
  locked, refused into a search box, too short refused.
- Masking: plain string, MCP content array, value split by spaces in the output, several values,
  nothing to mask returns the output unchanged.
- Grep refused after a fill; allowed before.
- Prompt part lists only matching sites.
- The secret value appears in no `agent_event` row, no audit row and no app log line after a fake
  session that fills and reads a page back (use the scripted session pattern from
  `apps/api/test/agent.runner.test.ts`).

## Docs

docs/26 (slice 2 built note), docs/20 (browser agent: placeholders), docs/15 if a route changes,
CHANGELOG (Unreleased, Added), docs/memory-bank/activeContext.md.

## Not in this task

Task passes, cards, filling while the owner is away, a page to choose which tasks may use which login.
