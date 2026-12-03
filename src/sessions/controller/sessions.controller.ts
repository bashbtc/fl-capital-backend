import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ImpersonationAccess } from '../../impersonation/impersonation.js';
import { ImpersonationService } from '../../impersonation/service/impersonation.service.js';
import { SessionPolicy } from '../../authorization/policy/session.policy.js';
import { AuthCookieService } from '../../auth/service/auth-cookie.service.js';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { SessionsService } from '../service/sessions.service.js';
import { SessionResponseDto } from '../dto/session-response.dto.js';
import { ListSessionActivityQueryDto } from '../dto/list-session-activity-query.dto.js';
import { SessionActivityPageResponseDto } from '../dto/session-activity-response.dto.js';
import { ACCESS_COOKIE_SECURITY } from '../../openapi/create-openapi-document.js';

@ApiTags('Сессии')
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@Controller('sessions')
@Can(SessionPolicy, 'authenticated')
export class SessionsController {
  constructor(
    private readonly sessions: SessionsService,
    private readonly cookies: AuthCookieService,
    private readonly impersonation: ImpersonationService,
  ) {}

  @Get()
  @ImpersonationAccess('read')
  @ApiOperation({ summary: 'Получить список сессий текущего пользователя' })
  @ApiOkResponse({
    description: 'Активные сессии текущего пользователя.',
    type: SessionResponseDto,
    isArray: true,
  })
  @ApiUnauthorizedResponse({
    description: 'Файл cookie с access-токеном недействителен.',
  })
  list(
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ): Promise<SessionResponseDto[]> {
    if (user.impersonation)
      return this.impersonation.sessionRead(
        user,
        request.id as string,
        (manager) => this.sessions.list(user.userId, user.sessionUuid, manager),
      );
    return this.sessions.list(user.userId, user.sessionUuid);
  }

  @Get(':sessionUuid/activity')
  @ApiOperation({
    summary: 'Получить сохранённую активность выбранной сессии',
  })
  @ApiParam({
    name: 'sessionUuid',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiQuery({
    name: 'cursor',
    required: false,
    type: String,
    description: 'Непрозрачный курсор, возвращённый на предыдущей странице.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    schema: {
      type: 'integer',
      minimum: 1,
      maximum: 100,
      default: 20,
      example: 20,
    },
  })
  @ApiOkResponse({
    description: 'Страница сохранённой активности сессии.',
    type: SessionActivityPageResponseDto,
  })
  @ApiNotFoundResponse({
    description:
      'Сессия с таким идентификатором не принадлежит текущему пользователю или не существует.',
  })
  @ApiUnauthorizedResponse({
    description: 'Файл cookie с access-токеном недействителен.',
  })
  activity(
    @CurrentUser() user: AuthPrincipal,
    @Param('sessionUuid', new ParseUUIDPipe({ version: '4' }))
    sessionUuid: string,
    @Query() query: ListSessionActivityQueryDto,
  ): Promise<SessionActivityPageResponseDto> {
    return this.sessions.activity(
      user.userId,
      sessionUuid,
      query.cursor,
      query.limit,
    );
  }

  @Delete(':sessionUuid')
  @HttpCode(204)
  @ApiOperation({ summary: 'Отозвать сессию текущего пользователя' })
  @ApiParam({
    name: 'sessionUuid',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiNoContentResponse({ description: 'Сессия отозвана.' })
  @ApiNotFoundResponse({
    description:
      'Активная сессия с таким идентификатором не принадлежит текущему пользователю или не существует.',
  })
  @ApiUnauthorizedResponse({
    description: 'Файл cookie с access-токеном недействителен.',
  })
  async revoke(
    @CurrentUser() user: AuthPrincipal,
    @Param('sessionUuid', new ParseUUIDPipe({ version: '4' }))
    sessionUuid: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.sessions.revokeOwned(user.userId, sessionUuid);

    if (sessionUuid === user.sessionUuid) {
      this.cookies.clear(response);
    }
  }
}
