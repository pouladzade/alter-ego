// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./unpdf.d.ts" />

export interface ExtractedPage {
  pageNo: number;
  text: string;
}

export type ExtractionResult =
  | { ok: true; mimeType: string; pages: ExtractedPage[] }
  | { ok: false; mimeType: string; reason: string };

/**
 * Extracts text from a supported document type. Plain text and Markdown are
 * decoded directly; PDFs are parsed with Mozilla's PDF.js through `unpdf`
 * (loaded dynamically so the ESM-only dependency stays isolated). Unsupported
 * types are reported honestly rather than guessed.
 */
export async function extractText(buffer: Buffer, mimeType: string): Promise<ExtractionResult> {
  const normalized = mimeType.toLowerCase();

  if (normalized === 'text/plain' || normalized === 'text/markdown') {
    const text = buffer.toString('utf8');
    return { ok: true, mimeType: normalized, pages: [{ pageNo: 1, text }] };
  }

  if (normalized === 'application/pdf') {
    try {
      const { getDocumentProxy, extractText: extractPdfText } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const result = await extractPdfText(pdf, { mergePages: false });
      const texts = Array.isArray(result.text) ? result.text : [result.text];
      const pages = texts
        .map((text, index) => ({ pageNo: index + 1, text: text ?? '' }))
        .filter((page) => page.text.trim().length > 0);
      return { ok: true, mimeType: normalized, pages };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return { ok: false, mimeType: normalized, reason: `PDF extraction failed: ${reason}` };
    }
  }

  return {
    ok: false,
    mimeType: normalized,
    reason: `unsupported content type: ${mimeType}`,
  };
}
