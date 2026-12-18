import { Inject, Injectable, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { DocumentSummary, VaultFileDetail } from '@alter-ego/shared';
import {
  DocumentRecordRepository,
  VaultRepository,
  VaultStore,
  cutPassages,
  extractText,
  isAllowedMimeType,
  isAllowedExtension,
  MAX_UPLOAD_BYTES,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { AppException, notFound, unsupported, validation } from '../errors';

export interface UploadInput {
  fileName: string;
  mimeType: string;
  content: Buffer;
}

export interface DownloadResult {
  fileName: string;
  mimeType: string;
  content: Buffer;
}

/**
 * Document vault operations: upload with type/size/traversal limits, content
 * hash versioning, extraction to passages (plain text and PDF), download, and
 * tombstone deletion with index removal.
 */
@Injectable()
export class DocumentsService {
  constructor(
    @Inject(VaultRepository) private readonly vault: VaultRepository,
    @Inject(VaultStore) private readonly store: VaultStore,
    @Optional()
    @Inject(DocumentRecordRepository)
    private readonly records: DocumentRecordRepository | null = null,
  ) {}

  async upload(ctx: AuthorizationContext, input: UploadInput): Promise<DocumentSummary> {
    requireOwner(ctx);

    // Path traversal protection: the logical name must stay within the vault.
    let relativePath: string;
    try {
      relativePath = VaultStore.sanitizeRelativePath(input.fileName);
    } catch (err) {
      throw validation(err instanceof Error ? err.message : 'invalid file name');
    }

    // Type and extension whitelist.
    if (!isAllowedMimeType(input.mimeType)) {
      throw unsupported(`unsupported content type: ${input.mimeType}`);
    }
    if (!isAllowedExtension(input.fileName)) {
      throw unsupported(`unsupported file extension: ${input.fileName}`);
    }

    // Size limit (defense in depth; the HTTP layer also streams with a cap).
    if (input.content.length > MAX_UPLOAD_BYTES) {
      throw new AppException(
        'PAYLOAD_TOO_LARGE',
        `file exceeds the ${MAX_UPLOAD_BYTES} byte upload limit`,
        413,
      );
    }

    const { contentHash, sizeBytes } = await this.store.storeBuffer(input.content);

    // A deleted file at this path stays deleted; the upload becomes a new file.
    const vaultFile = this.vault.liveFileOrNew(relativePath);
    const version = this.vault.addVersion(vaultFile.id, {
      contentHash,
      mimeType: input.mimeType,
      sizeBytes,
      origin: 'uploaded',
    });

    const jobId = this.vault.createIngestionJob(version.id);
    const result = await extractText(input.content, input.mimeType);

    if (!result.ok) {
      this.vault.updateIngestionJob(jobId, 'failed', result.reason);
      throw unsupported(result.reason);
    }

    const documentId = this.vault.createDocument(version.id, input.mimeType);
    for (const page of result.pages) {
      this.vault.addPage(documentId, page.pageNo, contentHashFor(page.text));
      for (const passage of cutPassages(page.text)) {
        this.vault.addPassage({
          documentId,
          vaultFileVersionId: version.id,
          pageNo: page.pageNo,
          startOffset: passage.startOffset,
          endOffset: passage.endOffset,
          text: passage.text,
          textHash: contentHashFor(passage.text),
        });
      }
    }
    this.vault.updateIngestionJob(jobId, 'completed');

    const summary = this.vault.getDocumentByVersion(version.id);
    if (!summary) {
      throw notFound('document', version.id);
    }
    return summary;
  }

  listFiles(ctx: AuthorizationContext): VaultFileDetail[] {
    requireOwner(ctx);
    return this.vault
      .listFiles()
      .map((file) => this.vault.getVaultFileDetail(file.id))
      .filter((detail): detail is VaultFileDetail => detail !== null);
  }

  listDocuments(ctx: AuthorizationContext): DocumentSummary[] {
    requireOwner(ctx);
    return this.vault.listDocuments();
  }

  async download(ctx: AuthorizationContext, vaultFileId: string): Promise<DownloadResult> {
    requireOwner(ctx);
    const file = this.vault.getVaultFileById(vaultFileId);
    if (!file || file.deletedAt !== null) {
      throw notFound('vault file', vaultFileId);
    }
    const detail = this.vault.getVaultFileDetail(vaultFileId);
    const latest = detail?.versions[detail.versions.length - 1];
    if (!latest) {
      throw notFound('vault file version', vaultFileId);
    }
    const content = await this.store.openBlob(latest.contentHash);
    if (!content) {
      throw notFound('vault blob', latest.contentHash);
    }
    return { fileName: file.relativePath, mimeType: latest.mimeType, content };
  }

  delete(ctx: AuthorizationContext, vaultFileId: string): void {
    requireOwner(ctx);
    const file = this.vault.getVaultFileById(vaultFileId);
    if (!file || file.deletedAt !== null) {
      throw notFound('vault file', vaultFileId);
    }
    // Tombstone + passage invalidation + FTS removal; physical blob removal is
    // governed by the retention policy and deferred. Deleting a document also
    // deletes its record, so a later re-upload never finds stale details.
    this.vault.tombstoneFile(vaultFileId);
    this.records?.deleteForVaultFile(vaultFileId);
  }
}

function contentHashFor(text: string): string {
  // SHA-256 content hash: stable, collision-resistant, and reused for evidence.
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
