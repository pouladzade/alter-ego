/**
 * Minimal injectable HTTP transport so the Gmail connector is testable with a
 * fake transport and never touches a real account in synthetic tests.
 */
export interface HttpRequest {
  method: 'GET' | 'POST';
  url: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  body: string;
}

export interface HttpTransport {
  request(input: HttpRequest): Promise<HttpResponse>;
}

/** Default transport over global `fetch` (Node 22+). */
export class FetchHttpTransport implements HttpTransport {
  async request(input: HttpRequest): Promise<HttpResponse> {
    const init: RequestInit = { method: input.method };
    if (input.headers !== undefined) {
      init.headers = input.headers;
    }
    if (input.body !== undefined) {
      init.body = input.body;
    }
    const res = await fetch(input.url, init);
    const body = await res.text();
    return { status: res.status, body };
  }
}
