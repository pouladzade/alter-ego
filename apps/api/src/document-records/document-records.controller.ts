import { Body, Controller, Delete, Get, Param, Put, Query, Req } from '@nestjs/common';
import type {
  DocumentRecord,
  DocumentSetMissingResponse,
  DocumentTypesResponse,
  DocumentsEndingResponse,
} from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { DEFAULT_ENDING_DAYS, DocumentRecordsService } from './document-records.service';

/**
 * Document records, types and sets. The paths have two or three parts, so they
 * never meet the documents controller's `:id` and `:id/download`.
 */
@Controller('documents')
export class DocumentRecordsController {
  constructor(private readonly records: DocumentRecordsService) {}

  @Get('types')
  types(@Req() req: AuthenticatedRequest): DocumentTypesResponse {
    return this.records.types(ownerContextFor(req, 'owner-ui'));
  }

  @Get('records')
  list(@Req() req: AuthenticatedRequest): DocumentRecord[] {
    return this.records.list(ownerContextFor(req, 'owner-ui'));
  }

  @Get('ending')
  ending(@Req() req: AuthenticatedRequest, @Query('days') days?: string): DocumentsEndingResponse {
    const parsed = days === undefined ? DEFAULT_ENDING_DAYS : Number(days);
    return this.records.ending(ownerContextFor(req, 'owner-ui'), parsed);
  }

  @Get('sets/:setId/missing')
  missing(
    @Req() req: AuthenticatedRequest,
    @Param('setId') setId: string,
    @Query('period') period?: string,
  ): DocumentSetMissingResponse {
    return this.records.missing(ownerContextFor(req, 'owner-ui'), setId, period ?? null);
  }

  @Put(':documentId/record')
  save(
    @Req() req: AuthenticatedRequest,
    @Param('documentId') documentId: string,
    @Body() body: unknown,
  ): DocumentRecord {
    return this.records.save(
      ownerContextFor(req, 'owner-ui document record'),
      documentId,
      body,
      'confirmed',
    );
  }

  @Delete(':documentId/record')
  remove(
    @Req() req: AuthenticatedRequest,
    @Param('documentId') documentId: string,
  ): { deleted: boolean } {
    return {
      deleted: this.records.remove(ownerContextFor(req, 'owner-ui document record'), documentId),
    };
  }
}
