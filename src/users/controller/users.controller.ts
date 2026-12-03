import { ApplicationErrorResponseDto } from '../../errors/http-error.js';
import type { Request } from 'express';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { CurrentUser } from '@nestjs/authentication';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { UserAdministrationPolicy } from '../../authorization/policy/user-administration.policy.js';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { ACCESS_COOKIE_SECURITY } from '../../openapi/create-openapi-document.js';
import { ListSessionActivityQueryDto } from '../../sessions/dto/list-session-activity-query.dto.js';
import { SessionActivityPageResponseDto } from '../../sessions/dto/session-activity-response.dto.js';
import { SessionsService } from '../../sessions/service/sessions.service.js';
import { CreateUserDto } from '../dto/create-user.dto.js';
import { ListUsersQueryDto } from '../dto/list-users-query.dto.js';
import { ListUserSessionsQueryDto } from '../dto/list-user-sessions-query.dto.js';
import { UpdateUserDto } from '../dto/update-user.dto.js';
import {
  OptionalUserActionReasonDto,
  UserActionReasonDto,
} from '../dto/user-action.dto.js';
import {
  PasswordResetResponseDto,
  UserAdministrationResponseDto,
  UserPageResponseDto,
  UserProvisioningResponseDto,
} from '../dto/user-administration-response.dto.js';
import { UserSessionPageResponseDto } from '../dto/user-session-response.dto.js';
import { UserActivityPageResponseDto } from '../dto/user-activity-response.dto.js';
import { UserAdministrationService } from '../service/user-administration.service.js';

@ApiTags('Пользователи')
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@Controller('users')
export class UsersController {
  constructor(
    private readonly administration: UserAdministrationService,
    private readonly sessions: SessionsService,
    private readonly auditContext: AuditContextFactory,
  ) {}

  @Get()
  @Can(UserAdministrationPolicy, 'read')
  @ApiOperation({ summary: 'Получить страницу пользователей' })
  @ApiOkResponse({
    type: UserPageResponseDto,
    description: 'Страница пользователей получена.',
  })
  @ApiQuery({ name: 'q', required: false, type: String, maxLength: 200 })
  @ApiQuery({ name: 'role', required: false, enum: ['administrator', 'user'] })
  @ApiQuery({ name: 'status', required: false, enum: ['active', 'blocked'] })
  @ApiQuery({
    name: 'mfaState',
    required: false,
    enum: ['enrolled', 'enrollment_required'],
  })
  @ApiQuery({
    name: 'sort',
    required: false,
    enum: ['name', 'role', 'status', 'mfa', 'lastSignIn', 'userId'],
    schema: { default: 'name' },
  })
  @ApiQuery({
    name: 'direction',
    required: false,
    enum: ['asc', 'desc'],
    schema: { default: 'asc' },
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    minimum: 1,
    schema: { default: 1 },
  })
  @ApiQuery({
    name: 'pageSize',
    required: false,
    type: Number,
    minimum: 1,
    maximum: 100,
    schema: { default: 20 },
  })
  @ApiUnauthorizedResponse({ description: 'Access cookie недействителен.' })
  @ApiForbiddenResponse({ description: 'Недостаточно прав.' })
  list(@Query() query: ListUsersQueryDto): Promise<UserPageResponseDto> {
    return this.administration.list(query);
  }

  @Get(':userId')
  @Can(UserAdministrationPolicy, 'read')
  @ApiOperation({ summary: 'Получить профиль пользователя' })
  @ApiParam({ name: 'userId', schema: { type: 'integer', minimum: 1 } })
  @ApiOkResponse({
    type: UserAdministrationResponseDto,
    description: 'Профиль пользователя получен.',
  })
  @ApiNotFoundResponse({ description: 'Пользователь не существует.' })
  @ApiUnauthorizedResponse({ description: 'Access cookie недействителен.' })
  @ApiForbiddenResponse({ description: 'Недостаточно прав.' })
  get(
    @Param('userId', ParseIntPipe) userId: number,
  ): Promise<UserAdministrationResponseDto> {
    return this.administration.get(userId);
  }

  @Get(':userId/activity')
  @Can(UserAdministrationPolicy, 'readSessions')
  @ApiOperation({ summary: 'Получить общую активность пользователя' })
  @ApiParam({ name: 'userId', schema: { type: 'integer', minimum: 1 } })
  @ApiOkResponse({
    type: UserActivityPageResponseDto,
    description: 'Страница активности пользователя получена.',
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
    type: Number,
    minimum: 1,
    maximum: 100,
    schema: { default: 20 },
  })
  activity(
    @Param('userId', ParseIntPipe) userId: number,
    @Query() query: ListSessionActivityQueryDto,
  ): Promise<UserActivityPageResponseDto> {
    return this.administration.activity(userId, query.cursor, query.limit);
  }

  @Get(':userId/sessions')
  @Can(UserAdministrationPolicy, 'readSessions')
  @ApiOperation({ summary: 'Получить страницу сеансов пользователя' })
  @ApiParam({ name: 'userId', schema: { type: 'integer', minimum: 1 } })
  @ApiOkResponse({
    type: UserSessionPageResponseDto,
    description: 'Страница сеансов пользователя получена.',
  })
  @ApiQuery({
    name: 'state',
    required: false,
    enum: ['all', 'active', 'ended'],
    schema: { default: 'all' },
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    minimum: 1,
    schema: { default: 1 },
  })
  @ApiQuery({
    name: 'pageSize',
    required: false,
    type: Number,
    minimum: 1,
    maximum: 100,
    schema: { default: 20 },
  })
  listSessions(
    @Param('userId', ParseIntPipe) userId: number,
    @Query() query: ListUserSessionsQueryDto,
  ): Promise<UserSessionPageResponseDto> {
    return this.sessions.listForAdministrator(
      userId,
      query.state,
      query.page,
      query.pageSize,
    );
  }

  @Get(':userId/sessions/:sessionUuid/activity')
  @Can(UserAdministrationPolicy, 'readSessions')
  @ApiOperation({ summary: 'Получить активность сеанса пользователя' })
  @ApiParam({ name: 'userId', schema: { type: 'integer', minimum: 1 } })
  @ApiParam({ name: 'sessionUuid', schema: { type: 'string', format: 'uuid' } })
  @ApiOkResponse({
    type: SessionActivityPageResponseDto,
    description: 'Страница активности сеанса получена.',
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
    type: Number,
    minimum: 1,
    maximum: 100,
    schema: { default: 20 },
  })
  sessionActivity(
    @Param('userId', ParseIntPipe) userId: number,
    @Param('sessionUuid', new ParseUUIDPipe({ version: '4' }))
    sessionUuid: string,
    @Query() query: ListSessionActivityQueryDto,
  ): Promise<SessionActivityPageResponseDto> {
    return this.sessions.activity(
      userId,
      sessionUuid,
      query.cursor,
      query.limit,
    );
  }

  @Delete(':userId/sessions/:sessionUuid')
  @Can(UserAdministrationPolicy, 'revokeSession')
  @HttpCode(204)
  @ApiOperation({ summary: 'Завершить сеанс пользователя' })
  @ApiParam({ name: 'userId', schema: { type: 'integer', minimum: 1 } })
  @ApiParam({ name: 'sessionUuid', schema: { type: 'string', format: 'uuid' } })
  @ApiNoContentResponse({ description: 'Сеанс завершён.' })
  async revokeSession(
    @CurrentUser() actor: AuthPrincipal,
    @Req() request: Request,
    @Param('userId', ParseIntPipe) userId: number,
    @Param('sessionUuid', new ParseUUIDPipe({ version: '4' }))
    sessionUuid: string,
  ): Promise<void> {
    await this.administration.revokeSession(
      this.auditContext.fromUser(actor, request.id),
      userId,
      sessionUuid,
    );
  }

  @Post()
  @Can(UserAdministrationPolicy, 'provision')
  @ApiOperation({
    summary: 'Создать пользователя с временным паролем',
    description: 'Требуется роль администратора.',
  })
  @ApiBody({ type: CreateUserDto })
  @ApiCreatedResponse({
    type: UserProvisioningResponseDto,
    description: 'Пользователь создан, временный пароль возвращён один раз.',
  })
  @ApiBadRequestResponse({ description: 'Недопустимые данные.' })
  @ApiUnauthorizedResponse({ description: 'Access cookie недействителен.' })
  @ApiForbiddenResponse({ description: 'Недостаточно прав.' })
  @ApiConflictResponse({
    type: ApplicationErrorResponseDto,
    description: 'Email уже зарезервирован.',
  })
  create(
    @CurrentUser() actor: AuthPrincipal,
    @Req() request: Request,
    @Body() input: CreateUserDto,
  ): Promise<UserProvisioningResponseDto> {
    return this.administration.provision(
      this.auditContext.fromUser(actor, request.id),
      input,
    );
  }

  @Patch(':userId')
  @Can(UserAdministrationPolicy, 'update')
  @ApiOperation({ summary: 'Изменить профиль и роль пользователя' })
  @ApiParam({ name: 'userId', schema: { type: 'integer', minimum: 1 } })
  @ApiOkResponse({
    type: UserAdministrationResponseDto,
    description: 'Профиль пользователя изменён.',
  })
  @ApiBody({ type: UpdateUserDto })
  @ApiBadRequestResponse({ description: 'Недопустимые данные.' })
  @ApiConflictResponse({
    type: ApplicationErrorResponseDto,
    description: 'Email занят или профиль устарел.',
  })
  @ApiNotFoundResponse({ description: 'Пользователь не существует.' })
  update(
    @CurrentUser() actor: AuthPrincipal,
    @Req() request: Request,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() input: UpdateUserDto,
  ): Promise<UserAdministrationResponseDto> {
    return this.administration.update(
      this.auditContext.fromUser(actor, request.id),
      userId,
      input,
    );
  }

  @Post(':userId/block')
  @Can(UserAdministrationPolicy, 'block')
  @HttpCode(200)
  @ApiOperation({ summary: 'Заблокировать пользователя' })
  @ApiParam({ name: 'userId', schema: { type: 'integer', minimum: 1 } })
  @ApiOkResponse({
    type: UserAdministrationResponseDto,
    description: 'Пользователь заблокирован.',
  })
  @ApiBody({ type: UserActionReasonDto })
  @ApiConflictResponse({ description: 'Переход состояния запрещён.' })
  block(
    @CurrentUser() actor: AuthPrincipal,
    @Req() request: Request,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() input: UserActionReasonDto,
  ): Promise<UserAdministrationResponseDto> {
    return this.administration.block(
      this.auditContext.fromUser(actor, request.id),
      userId,
      input.reason,
    );
  }

  @Post(':userId/unblock')
  @Can(UserAdministrationPolicy, 'block')
  @HttpCode(200)
  @ApiOperation({ summary: 'Разблокировать пользователя' })
  @ApiParam({ name: 'userId', schema: { type: 'integer', minimum: 1 } })
  @ApiOkResponse({
    type: UserAdministrationResponseDto,
    description: 'Пользователь разблокирован.',
  })
  @ApiBody({ type: UserActionReasonDto })
  @ApiConflictResponse({ description: 'Переход состояния запрещён.' })
  unblock(
    @CurrentUser() actor: AuthPrincipal,
    @Req() request: Request,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() input: UserActionReasonDto,
  ): Promise<UserAdministrationResponseDto> {
    return this.administration.unblock(
      this.auditContext.fromUser(actor, request.id),
      userId,
      input.reason,
    );
  }

  @Post(':userId/reset-password')
  @Can(UserAdministrationPolicy, 'resetPassword')
  @ApiOperation({
    summary: 'Выдать пользователю новый временный пароль',
    description: 'Все сессии пользователя будут аннулированы.',
  })
  @ApiParam({ name: 'userId', schema: { type: 'integer', minimum: 1 } })
  @ApiCreatedResponse({
    type: PasswordResetResponseDto,
    description: 'Новый временный пароль возвращён один раз.',
  })
  @ApiBody({ type: OptionalUserActionReasonDto })
  @ApiNotFoundResponse({ description: 'Пользователь не существует.' })
  resetPassword(
    @CurrentUser() actor: AuthPrincipal,
    @Req() request: Request,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() input: OptionalUserActionReasonDto,
  ): Promise<PasswordResetResponseDto> {
    return this.administration.resetPassword(
      this.auditContext.fromUser(actor, request.id),
      userId,
      input.reason,
    );
  }

  @Post(':userId/reset-mfa')
  @Can(UserAdministrationPolicy, 'resetMfa')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Сбросить MFA пользователя',
    description: 'Все сессии пользователя будут аннулированы.',
  })
  @ApiParam({ name: 'userId', schema: { type: 'integer', minimum: 1 } })
  @ApiNoContentResponse({ description: 'MFA сброшена.' })
  @ApiBody({ type: UserActionReasonDto })
  @ApiNotFoundResponse({ description: 'Пользователь не существует.' })
  async resetMfa(
    @CurrentUser() actor: AuthPrincipal,
    @Req() request: Request,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() input: UserActionReasonDto,
  ): Promise<void> {
    await this.administration.resetMfa(
      this.auditContext.fromUser(actor, request.id),
      userId,
      input.reason,
    );
  }
}
