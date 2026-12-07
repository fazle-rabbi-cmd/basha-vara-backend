import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { MessagingGateway } from './gateway.gateway.js';

interface AuthenticatedMutationRequest {
  method: string;
  originalUrl?: string;
  url?: string;
  user?: { id?: string };
}

@Injectable()
export class DataSyncInterceptor implements NestInterceptor {
  constructor(private readonly messagingGateway: MessagingGateway) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuthenticatedMutationRequest>();
    const userId = request.user?.id;
    const method = request.method?.toUpperCase();
    const endpoint = (request.originalUrl || request.url || '').split('?')[0];

    if (!userId || !method || ['GET', 'HEAD', 'OPTIONS'].includes(method) || endpoint.includes('/auth/')) {
      return next.handle();
    }

    return next.handle().pipe(
      tap((result: unknown) => {
        try {
          this.messagingGateway.notifyDataChanged(userId, endpoint, method);

          if (
            method === 'POST' &&
            endpoint.endsWith('/messages') &&
            typeof result === 'object' &&
            result !== null &&
            'senderId' in result &&
            'receiverId' in result
          ) {
            const message = result as { senderId: string; receiverId: string };
            if (message.senderId === userId) this.messagingGateway.notifyNewMessage(message);
          }

          const readConversationMatch = endpoint.match(/\/messages\/conversation\/([^/]+)\/read$/);
          if (method === 'PATCH' && readConversationMatch) {
            this.messagingGateway.notifyMessagesRead(
              decodeURIComponent(readConversationMatch[1]),
              userId,
            );
          }
        } catch (error) {
          console.error('Failed to emit data-change WebSocket event:', error);
        }
      }),
    );
  }
}