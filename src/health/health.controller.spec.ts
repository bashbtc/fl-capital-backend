import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('reports readiness only after PostgreSQL answers', async () => {
    const query = vi.fn().mockResolvedValue([{ '?column?': 1 }]);
    const module = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: DataSource, useValue: { query } }],
    }).compile();

    await expect(module.get(HealthController).getReadiness()).resolves.toEqual({
      status: 'ok',
    });
    expect(query).toHaveBeenCalledWith('SELECT 1');
  });

  it('rejects readiness when PostgreSQL is unavailable', async () => {
    const module = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        {
          provide: DataSource,
          useValue: {
            query: vi.fn().mockRejectedValue(new Error('unavailable')),
          },
        },
      ],
    }).compile();

    await expect(module.get(HealthController).getReadiness()).rejects.toThrow(
      'unavailable',
    );
  });
});
