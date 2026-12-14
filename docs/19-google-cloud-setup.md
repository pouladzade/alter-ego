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
2. In [Google Auth Platform](https://console.cloud.google.com/auth/overview),
   configure the audience. For an app used only by the project creator's
   Google Account, choose **Personal mode** when available. It is a one-time
   choice and cannot later be changed to External. If you need a different
   account, choose **External**, add that account as a test user while the app
   is in Testing, and review Google's testing limits before relying on the
   connection. See [Manage App Audience](https://support.google.com/cloud/answer/15549945).
3. In **Google Auth Platform → Clients**, create an OAuth client with
   application type **Desktop app**. See [Manage OAuth Clients](https://support.google.com/cloud/answer/15549257).
4. Copy the generated **Client ID** into the local UI. Desktop clients use a
   loopback redirect; the app currently sends
   `http://127.0.0.1:3000/oauth2callback`. Desktop client setup normally does
   not ask you to register that URI separately. Google's
   [desktop OAuth guide](https://developers.google.com/identity/protocols/oauth2/native-app)
   documents loopback redirects and PKCE. This exact callback path has not
   been validated with a live Google client yet.
5. Google may also issue a **Client secret** for a Desktop client. The token
   endpoint documents it as optional for this flow; the app accepts only the
   Client ID. Keep any downloaded client JSON private.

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

- [18 — Gmail connector and LinkedIn-assisted job source](18-gmail-linkedin.md)
- [17 — Provider execution](17-provider-execution.md)
- [11 — Installation and operations](11-installation-operations.md)
