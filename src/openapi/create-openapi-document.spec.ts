import { Controller, Get, type INestApplication } from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { createOpenApiDocument } from './create-openapi-document.js';

@Controller('probe')
class ProbeController {
  @ApiQuery({ name: 'zebra', required: false })
  @ApiQuery({ name: 'alpha', required: false })
  @Get()
  probe(): string {
    return 'ok';
  }
}

describe('createOpenApiDocument', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ProbeController],
    }).compile();
    app = module.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('defines fixed cookie schemes without bearer authentication', () => {
    const document = createOpenApiDocument(app);

    expect(document.info).toMatchObject({
      title: 'API бэкенда FL Capital',
      version: '1.0.0',
    });
    expect(document.components?.securitySchemes).toEqual({
      accessCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'flcapital_access',
      },
      refreshCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'flcapital_refresh',
      },
    });
    expect(
      document.paths['/probe']?.get?.parameters?.map((parameter) =>
        '$ref' in parameter ? parameter.$ref : parameter.name,
      ),
    ).toEqual(['alpha', 'zebra']);
  });
});
