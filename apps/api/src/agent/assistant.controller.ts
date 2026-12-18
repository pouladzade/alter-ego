import { Body, Controller, Post, Req } from '@nestjs/common';
import type { AgentEvent } from '@alter-ego/shared';
import { agentChatInputSchema } from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { validation } from '../errors';
import { AssistantService } from './assistant.service';

/** The chat with the clone. */
@Controller('agent')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Post('chat')
  chat(@Req() req: AuthenticatedRequest, @Body() body: unknown): AgentEvent {
    const input = agentChatInputSchema.safeParse(body);
    if (!input.success) {
      throw validation('invalid request body');
    }
    return this.assistant.send(
      ownerContextFor(req, 'agent.chat'),
      input.data.message,
      input.data.via,
    );
  }

  /** Starts a new conversation: the clone forgets the chat so far. Its memory stays. */
  @Post('chat/new')
  newConversation(@Req() req: AuthenticatedRequest): AgentEvent {
    return this.assistant.newConversation(ownerContextFor(req, 'agent.chat.new'));
  }
}
