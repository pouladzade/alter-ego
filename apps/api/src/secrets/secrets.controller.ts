import { Body, Controller, Delete, Get, Param, Post, Put, Req } from '@nestjs/common';
import type {
  SecretEntry,
  SecretsSetupResult,
  SecretsStatus,
  SecretsView,
  SecretValue,
} from '@alter-ego/shared';
import {
  secretInputSchema,
  secretsSetupInputSchema,
  secretsUnlockInputSchema,
  secretUpdateSchema,
} from '@alter-ego/shared';
import type { KeyringSecret } from '@alter-ego/storage';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { AppException } from '../errors';
import { SecretsService } from './secrets.service';

function parse<T>(
  schema: {
    safeParse: (input: unknown) => {
      success: boolean;
      data?: T;
      error?: { issues: { message: string }[] };
    };
  },
  body: unknown,
): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    // The contract writes its own sentences ("Give it a name."); show those, never
    // zod's wording, and never echo what was sent.
    const message = result.error?.issues[0]?.message ?? '';
    const own = /^[A-Z][^{}<>]*\.$/.test(message);
    throw new AppException('VALIDATION', own ? message : 'Check the fields and try again.', 400);
  }
  return result.data as T;
}

/** All routes sit behind the existing owner-session and CSRF guards. */
@Controller('secrets')
export class SecretsController {
  constructor(private readonly secrets: SecretsService) {}

  @Get()
  view(@Req() req: AuthenticatedRequest): SecretsView {
    return this.secrets.view(ownerContextFor(req, 'owner-ui secrets'));
  }

  @Post('setup')
  async setup(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<SecretsSetupResult> {
    const input = parse(secretsSetupInputSchema, body);
    return this.secrets.setup(ownerContextFor(req, 'owner-ui secrets setup'), input.passphrase);
  }

  @Post('unlock')
  async unlock(@Req() req: AuthenticatedRequest, @Body() body: unknown): Promise<SecretsStatus> {
    const input = parse(secretsUnlockInputSchema, body);
    const secret: KeyringSecret =
      'passphrase' in input
        ? { passphrase: input.passphrase }
        : { recoveryCode: input.recoveryCode };
    return this.secrets.unlock(ownerContextFor(req, 'owner-ui secrets unlock'), secret);
  }

  @Post('lock')
  lock(@Req() req: AuthenticatedRequest): SecretsStatus {
    return this.secrets.lock(ownerContextFor(req, 'owner-ui secrets lock'));
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown): SecretEntry {
    return this.secrets.create(
      ownerContextFor(req, 'owner-ui secrets create'),
      parse(secretInputSchema, body),
    );
  }

  @Put(':id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): SecretEntry {
    return this.secrets.update(
      ownerContextFor(req, 'owner-ui secrets update'),
      id,
      parse(secretUpdateSchema, body),
    );
  }

  @Delete(':id')
  delete(@Req() req: AuthenticatedRequest, @Param('id') id: string): { ok: boolean } {
    this.secrets.delete(ownerContextFor(req, 'owner-ui secrets delete'), id);
    return { ok: true };
  }

  @Post(':id/reveal')
  reveal(@Req() req: AuthenticatedRequest, @Param('id') id: string): SecretValue {
    return this.secrets.reveal(ownerContextFor(req, 'owner-ui secrets reveal'), id);
  }
}
