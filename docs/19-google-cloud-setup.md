# Owner setup guide — Gmail (browser-first) and provider login

> **Superseded (2026-12-16).** The Google Cloud OAuth setup steps this guide
> previously described were removed together with the Gmail connector. Gmail
> now runs through the browser-first agent, which reuses the owner's
> signed-in Chrome profile — no Google Cloud project, OAuth client, or Gmail
> API setup is needed. See [20](20-browser-agent.md). The provider login
> section at the bottom still applies.

Written **2026-12-14** for the V1 local installation; the OAuth section was
removed **2026-12-16**.

> **Honest statement:** no real Google or ChatGPT account was connected during
> development. Every path was verified with synthetic fixtures only; the steps
> below have not been executed against a live account and are provided as
> guidance, not as evidence of a completed activation.

## Gmail: no setup needed

Sign in to Gmail once in the browser profile the agent uses; the agent reuses
that session and never asks for a password. See
[20](20-browser-agent.md) for the profile, limits, and the task queue. The
Google Cloud Desktop OAuth client, Gmail API enablement, and scoped consent
steps this guide covered previously are no longer part of the application.

## Provider login (dedicated Codex home)

Provider runs use the owner's existing ChatGPT subscription through the local
Codex CLI, authenticated against a **dedicated isolated home**
(`<dataDir>/codex-home`), never against your normal `~/.codex` profile. The
application never copies or reads your auth tokens. To activate provider runs,
log in once against the isolated home yourself:

```bash
CODEX_HOME="$HOME/.local/share/alter-ego/codex-home" codex login
```

That path is the default Linux data directory. If `ALTER_EGO_DATA_DIR` is set
for your installation, use `$ALTER_EGO_DATA_DIR/codex-home` instead. Your
existing login in `~/.codex` does not activate this isolated profile.

The application never performs this login and never scrapes credentials. Until
this login succeeds, provider-assisted draft generation reports the provider
as unavailable and the manual draft path remains available (details in
[17](17-provider-execution.md)).

## Where to look next

- [20 — Browser-first agent](20-browser-agent.md)
- [17 — Provider execution](17-provider-execution.md)
- [11 — Installation and operations](11-installation-operations.md)
