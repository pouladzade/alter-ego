# Task 06: Cortex design foundation

Branch: `feat/browser-agent-board` (commit on it, do not push). Run after task 05
is committed.

Source of truth: `design/cortex/` (`tokens.css`, `icons.svg`, `components.md`,
`screens.md`, `ux-notes.md`). Read all of it first. Existing behavior and tests
must keep working; this task changes look and theming only, not features.

## Do

1. **Tokens.** Add the contents of `design/cortex/tokens.css` as the app's token
   layer (for example `apps/web/src/styles/tokens.css`, imported first in
   `main.tsx`). Do not edit the values. Then map the old CSS variables used by
   `styles.css`, `agent.css` and other component CSS onto the new tokens, so
   every existing screen renders in the new palette in light, dark and high
   contrast. Prefer replacing old variable names with the new tokens; where a
   file has many uses, define a small compatibility block that aliases the old
   names to new tokens, and note it in your final note.
2. **Fonts.** Self-host Space Grotesk, Inter and IBM Plex Mono through the
   `@fontsource` packages (OFL licensed), imported in `main.tsx`. No CDN links.
3. **Theme control.** A `useTheme` hook plus a small control in Settings (or the
   header if there is no Settings view): theme `system | light | dark` and a
   separate high-contrast toggle. Sets `data-theme` and `data-contrast` on
   `<html>`, persists in `localStorage`, defaults to the system preference. Set
   the attributes before first paint (small inline script in `index.html` or
   early call in `main.tsx`) so there is no flash. Test the hook's pure logic.
4. **Icons.** Put the sprite in `apps/web/public/icons.svg` (copy of
   `design/cortex/icons.svg`) and add `components/Icon.tsx`
   (`<Icon name="stop" size="md" />`, typed union of the 50 ids, uses
   `<use href="/icons.svg#id">`, `aria-hidden` unless a `label` prop is given).
   Check that the API serves `public` files (the built web app is served
   statically) and that the CSP allows it. Replace the existing ad hoc icons or
   emoji in the Agent board and nav with `Icon` where a matching id exists.
5. **Base styles.** The base rules at the end of `tokens.css` (focus-visible,
   reduced motion, selection) apply globally. Make sure buttons, inputs and
   links show the focus ring and that status is never color only (icon + text).

## Do not

- Do not change API code, shared schemas, migrations or any agent behavior.
- Do not build the Cortex sphere or the new command rail here (task 07).
- Do not add dependencies other than the three `@fontsource` packages.
- No `any`, no `!`, no `eslint-disable`.

## Done when

- `pnpm check` and `pnpm smoke` pass.
- Light, dark and high-contrast all render every existing view legibly (list
  which you checked and how; you cannot run a browser, so say so plainly if you
  only reviewed CSS).
- One commit: `feat(web): add the Cortex tokens, fonts, theme control and icon set`.
