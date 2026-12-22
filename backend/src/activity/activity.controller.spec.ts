import { StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { ActivityController } from './activity.controller';
import { ActivityService } from './activity.service';
import { ActivityQueryDto } from './dto/activity-query.dto';

async function readStream(file: StreamableFile): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of file.getStream()) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf-8');
}

describe('ActivityController', () => {
  let exportCsv: jest.Mock;
  let controller: ActivityController;
  let res: { set: jest.Mock };

  beforeEach(() => {
    exportCsv = jest.fn(async () => 'Account address,GABC\r\n');
    controller = new ActivityController({
      exportCsv,
    } as unknown as ActivityService);
    res = { set: jest.fn() };
  });

  describe('export', () => {
    const query = { address: 'GABC' } as ActivityQueryDto;

    it('exports the filtered query through the activity service', async () => {
      await controller.export(query, res as unknown as Response);

      expect(exportCsv).toHaveBeenCalledWith(query);
    });

    it('sets CSV content type and an attachment filename dated today', async () => {
      await controller.export(query, res as unknown as Response);

      const headers = res.set.mock.calls[0][0] as Record<string, string>;
      expect(headers['Content-Type']).toBe('text/csv; charset=utf-8');
      expect(headers['Content-Disposition']).toBe(
        `attachment; filename="stow-transactions-${new Date()
          .toISOString()
          .slice(0, 10)}.csv"`,
      );
    });

    it('returns the CSV as the response body', async () => {
      const file = await controller.export(query, res as unknown as Response);

      expect(file).toBeInstanceOf(StreamableFile);
      expect(await readStream(file)).toBe('Account address,GABC\r\n');
    });
  });
});
