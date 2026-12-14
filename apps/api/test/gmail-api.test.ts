import { describe, it, expect } from 'vitest';
import { HttpGmailApiClient } from '../src/integrations/gmail-api';
import type { HttpResponse, HttpTransport } from '../src/integrations/transport';

/** Records requests so the test can assert on the Authorization header. */
function recordingTransport(): {
  transport: HttpTransport;
  requests: Array<{ url: string; auth: string; method: string }>;
} {
  const requests: Array<{ url: string; auth: string; method: string }> = [];
  const transport: HttpTransport = {
    request(input): Promise<HttpResponse> {
      requests.push({
        url: input.url,
        auth: input.headers?.Authorization ?? '',
        method: input.method,
      });
      if (input.url.endsWith('/profile')) {
        return Promise.resolve({
          status: 200,
          body: JSON.stringify({ emailAddress: 'owner@example.test' }),
        });
      }
      if (input.url.endsWith('/messages/send')) {
        return Promise.resolve({
          status: 200,
          body: JSON.stringify({ id: 'sent-id', threadId: 'thread-1' }),
        });
      }
      return Promise.resolve({ status: 200, body: JSON.stringify({}) });
    },
  };
  return { transport, requests };
}

describe('HttpGmailApiClient (mocked HTTP transport)', () => {
  it('fetches the profile with the supplied access token (just-issued token path)', async () => {
    const { transport, requests } = recordingTransport();
    // The token supplier returns the just-issued token — no connected connection needed.
    const client = new HttpGmailApiClient(transport, () => Promise.resolve('ya29.just-issued'));
    const profile = await client.getProfile();
    expect(profile.email).toBe('owner@example.test');
    expect(requests[0]?.url).toContain('/profile');
    expect(requests[0]?.auth).toBe('Bearer ya29.just-issued');
  });

  it('sends a raw MIME message bound to a thread id', async () => {
    const { transport, requests } = recordingTransport();
    const client = new HttpGmailApiClient(transport, () => Promise.resolve('ya29.token'));
    const sent = await client.send('From: a@b\r\n\r\nbody', 'thread-1');
    expect(sent.id).toBe('sent-id');
    expect(requests[0]?.method).toBe('POST');
    expect(requests[0]?.auth).toBe('Bearer ya29.token');
  });
});

describe('HttpGmailApiClient.searchSent (reconciliation scoping)', () => {
  it('scopes the search to Sent (in:sent) and confirms only SENT-labeled messages', async () => {
    const requests: string[] = [];
    const transport: HttpTransport = {
      request(input): Promise<HttpResponse> {
        requests.push(input.url);
        if (input.url.includes('/messages?q=')) {
          return Promise.resolve({
            status: 200,
            body: JSON.stringify({ resultSizeEstimate: 1, messages: [{ id: 'm-1' }] }),
          });
        }
        // The follow-up label lookup.
        return Promise.resolve({
          status: 200,
          body: JSON.stringify({ labelIds: ['SENT', 'IMPORTANT'] }),
        });
      },
    };
    const client = new HttpGmailApiClient(transport, () => Promise.resolve('ya29.token'));
    const found = await client.searchSent('<x@mail.example>');
    expect(found).toEqual({ id: 'm-1' });
    const listUrl = requests.find((u) => u.includes('/messages?q='));
    expect(listUrl).toBeDefined();
    expect(decodeURIComponent(listUrl as string)).toContain('in:sent rfc822msgid:<x@mail.example>');
  });

  it('does not confirm a matched message that lacks the SENT label', async () => {
    const transport: HttpTransport = {
      request(input): Promise<HttpResponse> {
        if (input.url.includes('/messages?q=')) {
          return Promise.resolve({
            status: 200,
            body: JSON.stringify({ resultSizeEstimate: 1, messages: [{ id: 'incoming-1' }] }),
          });
        }
        // An incoming copy that is NOT in Sent: labelIds has no SENT.
        return Promise.resolve({
          status: 200,
          body: JSON.stringify({ labelIds: ['INBOX'] }),
        });
      },
    };
    const client = new HttpGmailApiClient(transport, () => Promise.resolve('ya29.token'));
    await expect(client.searchSent('<x@mail.example>')).resolves.toBeNull();
  });

  it('returns null when Sent has no match', async () => {
    const transport: HttpTransport = {
      request(input): Promise<HttpResponse> {
        void input;
        return Promise.resolve({ status: 200, body: JSON.stringify({ resultSizeEstimate: 0 }) });
      },
    };
    const client = new HttpGmailApiClient(transport, () => Promise.resolve('ya29.token'));
    await expect(client.searchSent('<x@mail.example>')).resolves.toBeNull();
  });
});
