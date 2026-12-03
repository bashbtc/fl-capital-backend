import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  getSchemaPath,
  type OpenAPIObject,
} from '@nestjs/swagger';
import { ApplicationErrorResponseDto } from '../errors/http-error.js';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
} from '../auth/auth.constants.js';

export const OPENAPI_TITLE = 'API бэкенда FL Capital';
export const OPENAPI_VERSION = '1.0.0';
export const ACCESS_COOKIE_SECURITY = 'accessCookie';
export const REFRESH_COOKIE_SECURITY = 'refreshCookie';

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const options = new DocumentBuilder()
    .setTitle(OPENAPI_TITLE)
    .setDescription(
      'Внутренний API бэк-офиса. Учётные данные браузера принимаются только в HttpOnly cookie с фиксированными именами и привязкой к хосту; Bearer-токены не поддерживаются.',
    )
    .setVersion(OPENAPI_VERSION)
    .addCookieAuth(
      ACCESS_COOKIE_NAME,
      { type: 'apiKey', in: 'cookie' },
      ACCESS_COOKIE_SECURITY,
    )
    .addCookieAuth(
      REFRESH_COOKIE_NAME,
      { type: 'apiKey', in: 'cookie' },
      REFRESH_COOKIE_SECURITY,
    )
    .build();

  const document = SwaggerModule.createDocument(app, options, {
    extraModels: [ApplicationErrorResponseDto],
    operationIdFactory: (controllerKey, methodKey) =>
      `${controllerKey.replace(/Controller$/, '')}_${methodKey}`,
  });

  for (const path of Object.values(document.paths)) {
    for (const method of [
      'get',
      'put',
      'post',
      'delete',
      'options',
      'head',
      'patch',
      'trace',
    ] as const) {
      const operation = path[method];
      if (operation) {
        operation.responses['500'] ??= {
          description:
            'Внутренняя ошибка сервера; подробности не раскрываются.',
        };
        operation.responses['503'] ??= {
          description: 'Сервис временно недоступен.',
        };
        for (const [status, response] of Object.entries(operation.responses)) {
          if (Number(status) >= 400 && response && !('$ref' in response))
            response.content = {
              'application/json': {
                schema: { $ref: getSchemaPath(ApplicationErrorResponseDto) },
              },
            };
        }
      }
      path[method]?.parameters?.sort((left, right) =>
        parameterKey(left).localeCompare(parameterKey(right)),
      );
    }
  }

  return document;
}

function parameterKey(value: { $ref: string } | { in: string; name: string }) {
  return '$ref' in value ? value.$ref : `${value.in}:${value.name}`;
}
