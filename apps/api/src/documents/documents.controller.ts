import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DocumentSummary, VaultFileDetail } from '@alter-ego/shared';
import {
  MAX_UPLOAD_BYTES,
  isAllowedMimeType,
  isAllowedExtension,
  resolveDataDir,
} from '@alter-ego/storage';
import { ownerContext } from '../authorization/authorization-context';
import { unsupported } from '../errors';
import { DocumentsService } from './documents.service';

const SPOOL_DIR = join(resolveDataDir(), 'spool');
mkdirSync(SPOOL_DIR, { recursive: true, mode: 0o700 });

/**
 * Streaming upload: multer writes the request body to disk as it arrives and
 * enforces the size limit mid-stream; the type/extension whitelist is applied
 * here and again in the service (defense in depth).
 */
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      dest: SPOOL_DIR,
      limits: { fileSize: MAX_UPLOAD_BYTES },
      fileFilter: (_req, file, cb) => {
        // Reject disallowed types early during streaming; the service
        // re-validates type, extension, and name as defense in depth.
        const allowed = isAllowedMimeType(file.mimetype) && isAllowedExtension(file.originalname);
        cb(null, allowed);
      },
    }),
  )
  upload(@UploadedFile() file: Express.Multer.File | undefined): Promise<DocumentSummary> {
    if (!file) {
      throw unsupported('no file uploaded');
    }
    try {
      const content = readFileSync(file.path);
      return this.documents.upload(ownerContext('owner-ui upload'), {
        fileName: file.originalname,
        mimeType: file.mimetype,
        content,
      });
    } finally {
      rmSync(file.path, { force: true });
    }
  }

  @Get()
  files(): VaultFileDetail[] {
    return this.documents.listFiles(ownerContext('owner-ui'));
  }

  @Get('docs')
  docs(): DocumentSummary[] {
    return this.documents.listDocuments(ownerContext('owner-ui'));
  }

  @Get(':id/download')
  async download(@Param('id') id: string, @Res() res: Response): Promise<void> {
    const result = await this.documents.download(ownerContext('owner-ui download'), id);
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
    res.send(result.content);
  }

  @Delete(':id')
  delete(@Param('id') id: string): { deleted: boolean } {
    this.documents.delete(ownerContext('owner-ui delete'), id);
    return { deleted: true };
  }
}
