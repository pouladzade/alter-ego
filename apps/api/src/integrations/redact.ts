/**
 * Redacts known secrets from arbitrary strings so tokens never reach logs,
 * model context, or error messages. Every secret handed to the mail connector
 * is registered here and scrubbed from any output the connector emits.
 */
export class Redactor {
  private readonly secrets = new Set<string>();

  register(secret: string): void {
    if (secret.length > 0) {
      this.secrets.add(secret);
    }
  }

  redact(input: string): string {
    let out = input;
    for (const secret of this.secrets) {
      out = out.split(secret).join('[REDACTED]');
    }
    return out;
  }
}

/** Pure helper: replaces every `secrets` occurrence in `input` with `[REDACTED]`. */
export function redactSecrets(input: string, secrets: readonly string[]): string {
  let out = input;
  for (const secret of secrets) {
    if (secret.length > 0) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}
