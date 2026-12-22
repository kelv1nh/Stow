import { BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import {
  DeliveryStatus,
  WebhookDeliveryLog,
} from '../entities/webhook-delivery-log.entity';
import { WebhookDispatcherService } from './webhook-dispatcher.service';
import { WebhooksService } from './webhooks.service';

function makeLog(overrides: Partial<WebhookDeliveryLog> = {}) {
  return {
    id: 'delivery-1',
    endpoint: {
      id: 'endpoint-1',
      url: 'https://example.com/hook',
      secret_key: 's',
    },
    event_type: 'deposit',
    payload: { amount: '10' },
    status: DeliveryStatus.PENDING,
    attempt_count: 0,
    attempt_history: [],
    next_retry_at: new Date(0),
    ...overrides,
  } as unknown as WebhookDeliveryLog;
}

describe('webhook delivery retries', () => {
  describe('WebhookDispatcherService', () => {
    it('records every attempt with its error and keeps retrying', async () => {
      const log = makeLog({ next_retry_at: new Date(0) });
      const deliveryLogRepo = {
        find: jest.fn().mockResolvedValue([log]),
        save: jest.fn(async (l) => l),
      };
      const endpointRepo = { save: jest.fn(async (e) => e) };
      const http = {
        axiosRef: { post: jest.fn().mockRejectedValue(new Error('timeout')) },
      };
      const dispatcher = new WebhookDispatcherService(
        endpointRepo as never,
        deliveryLogRepo as never,
        http as never,
      );

      await dispatcher.processPendingDeliveries();

      expect(log.status).toBe(DeliveryStatus.PENDING);
      expect(log.attempt_count).toBe(1);
      expect(log.error_message).toBe('timeout');
      expect(log.attempt_history).toEqual([
        expect.objectContaining({ attempt: 1, error_message: 'timeout' }),
      ]);
      expect(log.next_retry_at).toBeInstanceOf(Date);
    });

    it('marks the delivery failed and raises an alert after the final attempt', async () => {
      const log = makeLog({ attempt_count: 4 });
      const deliveryLogRepo = {
        find: jest.fn().mockResolvedValue([log]),
        save: jest.fn(async (l) => l),
      };
      const http = {
        axiosRef: { post: jest.fn().mockRejectedValue(new Error('500')) },
      };
      const errorSpy = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      const dispatcher = new WebhookDispatcherService(
        { save: jest.fn(async (e) => e) } as never,
        deliveryLogRepo as never,
        http as never,
      );

      await dispatcher.processPendingDeliveries();

      expect(log.status).toBe(DeliveryStatus.FAILED);
      expect(log.next_retry_at).toBeNull();
      expect(log.attempt_history).toEqual([
        expect.objectContaining({ attempt: 5, error_message: '500' }),
      ]);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('ALERT: webhook delivery delivery-1'),
      );
      errorSpy.mockRestore();
    });
  });

  describe('WebhooksService.retryDelivery', () => {
    it('re-queues a failed delivery with a fresh attempt budget', async () => {
      const log = makeLog({
        status: DeliveryStatus.FAILED,
        attempt_count: 5,
        next_retry_at: null,
      });
      const deliveryLogRepo = {
        findOne: jest.fn().mockResolvedValue(log),
        save: jest.fn(async (l) => l),
      };
      const service = new WebhooksService(
        {} as never,
        deliveryLogRepo as never,
      );

      const result = await service.retryDelivery('endpoint-1', 'delivery-1');

      expect(result.status).toBe(DeliveryStatus.PENDING);
      expect(result.attempt_count).toBe(0);
      expect(result.next_retry_at).toBeInstanceOf(Date);
    });

    it('refuses to retry a delivery that is not failed', async () => {
      const deliveryLogRepo = {
        findOne: jest
          .fn()
          .mockResolvedValue(makeLog({ status: DeliveryStatus.SUCCESS })),
        save: jest.fn(),
      };
      const service = new WebhooksService(
        {} as never,
        deliveryLogRepo as never,
      );

      await expect(
        service.retryDelivery('endpoint-1', 'delivery-1'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(deliveryLogRepo.save).not.toHaveBeenCalled();
    });

    it('returns not found for a delivery of another endpoint', async () => {
      const service = new WebhooksService(
        {} as never,
        {
          findOne: jest.fn().mockResolvedValue(null),
          save: jest.fn(),
        } as never,
      );

      await expect(
        service.retryDelivery('endpoint-1', 'missing'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
