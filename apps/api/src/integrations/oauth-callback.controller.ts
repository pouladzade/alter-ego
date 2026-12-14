import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../auth/public.decorator';

/**
 * The loopback page Google redirects to after the owner authorizes the Gmail
 * connector (`http://127.0.0.1:3000/oauth2callback`). It is intentionally
 * public and non-sensitive: it renders no server state and performs no state
 * change on the (unauthenticated) GET. Because the session cookie is
 * `SameSite=Strict`, Google's cross-site redirect back to loopback does not
 * carry the session; the page therefore only reads the ephemeral `code`/`state`
 * from the query string, clears them from the address bar *before* any network
 * activity (so the code never persists in browser history), and then makes a
 * same-origin, authenticated, CSRF-protected POST to complete the exchange.
 */
@Controller('oauth2callback')
export class OAuthCallbackController {
  @Public()
  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  render(): string {
    return CALLBACK_PAGE;
  }
}

const CALLBACK_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Gmail authorization</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 3rem auto; padding: 0 1rem; color: #1a1a1a; }
  h1 { font-size: 1.4rem; }
  .working { color: #555; }
  .ok { color: #1a7f37; font-weight: 600; }
  .error { color: #b42318; font-weight: 600; }
  .muted { color: #777; font-size: 0.9rem; }
  a { color: #0969da; }
</style>
</head>
<body>
<main>
  <h1>Gmail authorization</h1>
  <p id="result" class="working">Completing authorization…</p>
  <p class="muted">Once it succeeds you can close this tab and return to the <a href="/">dashboard</a>.</p>
</main>
<script>
(function () {
  var el = document.getElementById('result');
  function show(message, ok) {
    el.textContent = message;
    el.className = ok ? 'ok' : 'error';
  }
  var params = new URLSearchParams(window.location.search);
  var code = params.get('code');
  var state = params.get('state');
  var error = params.get('error');
  var errorDescription = params.get('error_description') || '';
  // Clear the ephemeral code/state/error from the address bar and history
  // *before* any network request, so the authorization code is never left in
  // browser history.
  history.replaceState(null, '', window.location.pathname);

  if (error) {
    show('Google authorization failed: ' + error + (errorDescription ? ' \u2014 ' + errorDescription : ''), false);
    return;
  }
  if (!code || !state) {
    show('The authorization redirect is missing a code or state.', false);
    return;
  }
  // Fetch a session-bound CSRF token from the same origin (the SameSite=Strict
  // session cookie is sent on this same-origin request), then complete the
  // exchange with a same-origin authenticated POST.
  fetch('/api/auth/csrf', { credentials: 'same-origin' })
    .then(function (r) {
      if (!r.ok) { throw new Error('not signed in (status ' + r.status + ')'); }
      return r.json();
    })
    .then(function (data) {
      return fetch('/api/integrations/gmail/complete', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': data.csrfToken },
        body: JSON.stringify({ code: code, state: state }),
      });
    })
    .then(function (r) {
      return r.json().then(function (body) { return { ok: r.ok, body: body }; });
    })
    .then(function (res) {
      if (res.ok) {
        var email = res.body && res.body.email ? res.body.email : 'the account';
        show('Gmail connected as ' + email + '. You can close this tab.', true);
      } else {
        show('Connection failed: ' + ((res.body && res.body.message) || 'unknown error'), false);
      }
    })
    .catch(function (err) {
      show('Connection failed: ' + (err && err.message ? err.message : String(err)), false);
    });
})();
</script>
</body>
</html>
`;
