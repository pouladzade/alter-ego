/**
 * Minimal ambient typing for the ESM-only `unpdf` package, so it resolves under
 * CommonJS (`Node`) module resolution. The real types live in
 * `unpdf/dist/index.d.mts`.
 */
declare module 'unpdf' {
  interface PdfProxy {
    numPages: number;
    destroy(): void;
  }

  function getDocumentProxy(data: Uint8Array): Promise<PdfProxy>;

  function extractText(
    pdf: PdfProxy,
    options?: { mergePages?: boolean },
  ): Promise<{ totalPages: number; text: string | string[] }>;
}
