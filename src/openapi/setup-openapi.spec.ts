import { Controller, Get } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { setupOpenApi } from './setup-openapi.js';

@Controller()
class ProbeController {
  @Get()
  probe(): string {
    return 'ok';
  }
}

describe('setupOpenApi', () => {
  it('does not mount documentation when it is disabled', async () => {
    const module = await Test.createTestingModule({
      controllers: [ProbeController],
    }).compile();
    const app = module.createNestApplication({ logger: false });

    try {
      setupOpenApi(app, false);
      await app.init();

      await request(app.getHttpServer() as Server)
        .get('/docs')
        .expect(404);
      await request(app.getHttpServer() as Server)
        .get('/docs/openapi.json')
        .expect(404);
    } finally {
      await app.close();
    }
  });

  it('mounts the UI and JSON document at unprefixed paths', () => {
    const setup = vi.spyOn(SwaggerModule, 'setup').mockImplementation(vi.fn());
    const app = {} as never;

    setupOpenApi(app, true);

    expect(setup).toHaveBeenCalledWith('docs', app, expect.any(Function), {
      jsonDocumentUrl: 'docs/openapi.json',
    });
  });

  it('serves a lazily generated OpenAPI document', async () => {
    const module = await Test.createTestingModule({
      controllers: [ProbeController],
    }).compile();
    const app = module.createNestApplication({ logger: false });

    try {
      setupOpenApi(app, true);
      await app.init();

      const response = await request(app.getHttpServer() as Server)
        .get('/docs/openapi.json')
        .expect(200);
      expect(response.body).toMatchObject({
        info: { title: 'API бэкенда FL Capital', version: '1.0.0' },
      });
    } finally {
      await app.close();
    }
  });
});
