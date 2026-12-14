# Owner setup guide — Google Cloud, Gmail, and the provider login

Written **2026-12-14** for the V1 local installation. This is the concise
owner-side checklist that activates the [Gmail connector and LinkedIn-assisted
job source](18-gmail-linkedin.md) and the provider draft runs
([17](17-provider-execution.md)). All steps are one-time unless noted.

> **Honest statement:** no real Google or ChatGPT account was connected during
> development. Every connector and provider path was verified with synthetic
> fixtures only; the steps below have not been executed against a live account
> and are provided as guidance, not as evidence of a completed activation.

## 1. Google Cloud: create a Desktop OAuth client (Personal mode)

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select an
   existing project or create one. A personal project works: pick a name,
   agree, and create.
2. The project must have a consent screen configured for an **External** test
   or production audience — the personal-mode default. See Google's
   [OAuth consent screen documentation](https://support.google.com/cloud/answer/10311615).
3. Create **OAuth client ID credentials**:
   [Google Cloud → APIs & Services → Credentials → Create credentials → OAuth
   client ID](https://support.google.com/cloud/answer/6158849). Choose
   application type **Desktop app**.
4. On the OAuth client details page add the loopback redirect URI the local
   app uses, exactly as shown:
   `http://127.0.0.1:3000/oauth2callback`. Google's guidance for this flow is
   the [native app (loopback) OAuth 2.0 for mobile & desktop
   apps](https://developers.google.com/identity/protocols/oauth2/native-app).
5. Copy the generated **Client ID** (the **Client secret** is only needed for
   older web-style clients; PKCE-only desktop clients get none). Neither value
   is ever bundled with alter-ego — you paste the client id into the local UI.

## 2. Enable the Gmail API

Enable it for the same project:
[Google Cloud → APIs & Services → Library → Gmail
API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) →
**Enable**. (General guidance:
[Enable and disable APIs](https://support.google.com/googleapi/answer/6158841).)

## 3. Requested scopes (exactly these, nothing more)

The app requests only the minimal separate scopes; the full
`https://mail.google.com/` scope and `gmail.modify` are **never** requested:

- `https://www.googleapis.com/auth/gmail.readonly` — read the mailbox
- `https://www.googleapis.com/auth/gmail.send` — send replies you dispatch

Scope reference: [Gmail API scopes](https://developers.google.com/gmail/api/auth/scopes).

## 4. Connect the local app

1. Launch alter-ego locally (`pnpm dev` from the repository, or the installed
   launch command) and sign in as the owner.
2. Open **Mail & Jobs → Gmail connection** and paste the Client ID, then
   **Configure**.
3. Click **Open Google authorization**; sign in to the Gmail account you want
   connected and consent to exactly the two scopes listed above.
4. Google redirects back to the loopback callback and the app completes the
   exchange automatically — no code needs to be copied. Refresh tokens are
   stored encrypted behind the secret-key passphrase you set in the same view.

## 5. Dedicated Codex-home login (provider draft runs)

Provider runs use the owner's existing ChatGPT subscription through the local
Codex CLI, authenticated against a **dedicated isolated home**
(`<dataDir>/codex-home`), never against your normal `~/.codex` profile. The
application never copies or reads your auth tokens. To activate provider runs,
log in once against the isolated home yourself:

```bash
CODEX_HOME="<dataDir>/codex-home" codex login
```

The application never performs this login and never scrapes credentials. Until
this login succeeds, provider-assisted draft generation reports the provider
as unavailable and the manual draft path remains available (details in
[17](17-provider-execution.md)).

## Where to look next

- [18 — Gmail connector and LinkedIn-assisted job source](18-gmail-linkedin.md)
- [17 — Provider execution](17-provider-execution.md)
- [11 — Installation and operations](11-installation-operations.md)
