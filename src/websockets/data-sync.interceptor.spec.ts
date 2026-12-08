import { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { vi } from 'vitest';
import { DataSyncInterceptor } from './data-sync.interceptor.js';
import { MessagingGateway } from './gateway.gateway.js';

describe('DataSyncInterceptor', () => {
  const messagingGateway = {
    notifyDataChanged: vi.fn(),
    notifyNewMessage: vi.fn(),
    notifyMessagesRead: vi.fn(),
  } as unknown as MessagingGateway;
  const interceptor = new DataSyncInterceptor(messagingGateway);
  const response = { success: true };

  afterEach(() => vi.clearAllMocks());

  const runInterceptor = async (request: Record<string, unknown>) => {
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    const next = { handle: () => of(response) } as CallHandler;
    return lastValueFrom(interceptor.intercept(context, next));
  };

  it('emits a resource invalidation to the authenticated user after a successful mutation', async () => {
    const result = await runInterceptor({
      method: 'PATCH',
      originalUrl: '/api/v1/properties/property-1/status?source=dashboard',
      user: { id: 'user-1' },
    });

    expect(result).toBe(response);
    expect(messagingGateway.notifyDataChanged).toHaveBeenCalledWith(
      'user-1', '/api/v1/properties/property-1/status', 'PATCH',
    );
  });

  it('does not emit for read requests or unauthenticated mutations', async () => {
    await runInterceptor({ method: 'GET', originalUrl: '/api/v1/properties', user: { id: 'user-1' } });
    await runInterceptor({ method: 'POST', originalUrl: '/api/v1/properties' });

    expect(messagingGateway.notifyDataChanged).not.toHaveBeenCalled();
  });

  it('does not fail the mutation response when socket emission fails', async () => {
    vi.mocked(messagingGateway.notifyDataChanged).mockImplementationOnce(() => {
      throw new Error('socket unavailable');
    });

    const result = await runInterceptor({
      method: 'DELETE',
      originalUrl: '/api/v1/favourites/property-1',
      user: { id: 'user-1' },
    });

    expect(result).toBe(response);
  });

  it('broadcasts REST-sent messages to both authenticated conversation rooms', async () => {
    const message = { id: 'message-1', senderId: 'user-1', receiverId: 'user-2' };
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ method: 'POST', originalUrl: '/api/v1/messages', user: { id: 'user-1' } }),
      }),
    } as unknown as ExecutionContext;
    const next = { handle: () => of(message) } as CallHandler;

    await lastValueFrom(interceptor.intercept(context, next));

    expect(messagingGateway.notifyNewMessage).toHaveBeenCalledWith(message);
  });

  it('broadcasts REST conversation read receipts to the message sender', async () => {
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'PATCH',
          originalUrl: '/api/v1/messages/conversation/user-2/read',
          user: { id: 'user-1' },
        }),
      }),
    } as unknown as ExecutionContext;
    const next = { handle: () => of(undefined) } as CallHandler;

    await lastValueFrom(interceptor.intercept(context, next));

    expect(messagingGateway.notifyMessagesRead).toHaveBeenCalledWith('user-2', 'user-1');
  });
});