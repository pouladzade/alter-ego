import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { lstatSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DocumentSummary, VaultFileDetail } from '@alter-ego/shared';
import {
  MAX_UPLOAD_BYTES,
  isAllowedMimeType,
  isAllowedExtension,
  resolveDataDir,
} from '@alter-ego/storage';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { unsupported, validation } from '../errors';
import { DocumentsService } from './documents.service';

const SPOOL_DIR = join(resolveDataDir(), 'spool');
mkdirSync(SPOOL_DIR, { recursive: true, mode: 0o700 });

/**
 * Streaming upload: multer writes the request body to disk as it arrives and
 * enforces the size limit mid-stream; the type/extension whitelist is applied
 * here and again in the service (defense in depth). Before reading, the file
 * is verified to be a regular file (not a symlink) so a planted symlink in the
 * spool directory cannot redirect the read elsewhere.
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
        const allowed = isAllowedMimeType(file.mimetype) && isAllowedExtension(file.originalname);
        cb(null, allowed);
      },
    }),
  )
  upload(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<DocumentSummary> {
    if (!file) {
      throw unsupported('no file uploaded');
    }
    try {
      const stat = lstatSync(file.path);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw validation('uploaded file is not a regular file');
      }
      const content = readFileSync(file.path);
      return this.documents.upload(ownerContextFor(req, 'owner-ui upload'), {
        fileName: file.originalname,
        mimeType: file.mimetype,
        content,
      });
    } finally {
      rmSync(file.path, { force: true });
    }
  }

  @Get()
  files(@Req() req: AuthenticatedRequest): VaultFileDetail[] {
    return this.documents.listFiles(ownerContextFor(req, 'owner-ui'));
  }

  @Get('docs')
  docs(@Req() req: AuthenticatedRequest): DocumentSummary[] {
    return this.documents.listDocuments(ownerContextFor(req, 'owner-ui'));
  }

  @Get(':id/download')
  async download(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.documents.download(ownerContextFor(req, 'owner-ui download'), id);
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
    res.send(result.content);
  }

  @Delete(':id')
  delete(@Req() req: AuthenticatedRequest, @Param('id') id: string): { deleted: boolean } {
    this.documents.delete(ownerContextFor(req, 'owner-ui delete'), id);
    return { deleted: true };
  }
}
