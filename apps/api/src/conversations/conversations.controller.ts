import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import type { Conversation, Message } from '@alter-ego/shared';
import { createConversationInputSchema, sendMessageInputSchema } from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { AppException } from '../errors';
import { ConversationsService } from './conversations.service';

function parse<T>(
  schema: { safeParse: (input: unknown) => { success: boolean; data?: T } },
  body: unknown,
): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new AppException('VALIDATION', 'invalid request body', 400);
  }
  return result.data as T;
}

@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest): Conversation[] {
    return this.conversations.listConversations(ownerContextFor(req, 'owner-ui conversations'));
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown): Conversation {
    const input = parse(createConversationInputSchema, body);
    return this.conversations.createConversation(
      ownerContextFor(req, 'owner-ui conversation create'),
      {
        caseId: input.caseId ?? null,
        title: input.title ?? null,
      },
    );
  }

  @Get(':id/messages')
  messages(@Req() req: AuthenticatedRequest, @Param('id') id: string): Message[] {
    return this.conversations.listMessages(ownerContextFor(req, 'owner-ui messages'), id);
  }

  @Post(':id/messages')
  async send(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<Message[]> {
    const input = parse(sendMessageInputSchema, body);
    if (input.conversationId !== id) {
      throw new AppException('VALIDATION', 'conversationId does not match path', 400);
    }
    return this.conversations.sendMessage(
      ownerContextFor(req, 'owner-ui message send'),
      id,
      input.body,
    );
  }
}
