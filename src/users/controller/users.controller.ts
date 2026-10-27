import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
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
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { UserAdministrationPolicy } from '../../authorization/policy/user-administration.policy.js';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { CreateUserDto } from '../dto/create-user.dto.js';
import { UserAdministrationService } from '../service/user-administration.service.js';
import {
  PasswordResetResponseDto,
  UserProvisioningResponseDto,
} from '../dto/user-administration-response.dto.js';
import { ACCESS_COOKIE_SECURITY } from '../../openapi/create-openapi-document.js';

@ApiTags('Пользователи')
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@Controller('users')
export class UsersController {
  constructor(private readonly administration: UserAdministrationService) {}

  @Post()
  @Can(UserAdministrationPolicy, 'provision')
  @ApiOperation({
    summary: 'Создать пользователя с временным паролем',
    description: 'Требуется роль администратора.',
  })
  @ApiBody({ type: CreateUserDto })
  @ApiCreatedResponse({
    description:
      'Пользователь создан; временный пароль возвращён администратору один раз.',
    type: UserProvisioningResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Тело запроса содержит недопустимые данные.',
  })
  @ApiUnauthorizedResponse({
    description: 'Файл cookie с access-токеном недействителен.',
  })
  @ApiForbiddenResponse({
    description: 'Текущий пользователь не является администратором.',
  })
  @ApiConflictResponse({
    description: 'Пользователь с таким адресом email уже существует.',
  })
  async create(
    @CurrentUser() actor: AuthPrincipal,
    @Body() input: CreateUserDto,
  ): Promise<UserProvisioningResponseDto> {
    const result = await this.administration.provision(
      actor.userId,
      input.email,
      input.roleCode,
    );
    return {
      user: {
        userId: result.user.userId,
        email: result.user.email,
        role: result.user.role.code,
        mustChangePassword: true,
        temporaryPasswordExpiresAt: result.user.temporaryPasswordExpiresAt!,
      },
      temporaryPassword: result.temporaryPassword,
    };
  }

  @Post(':userId/reset-password')
  @Can(UserAdministrationPolicy, 'resetPassword')
  @ApiOperation({
    summary: 'Выдать пользователю новый временный пароль',
    description:
      'Требуется роль администратора; все сессии пользователя будут аннулированы.',
  })
  @ApiParam({
    name: 'userId',
    schema: { type: 'integer', minimum: 1 },
  })
  @ApiCreatedResponse({
    description:
      'Новый временный пароль создан и возвращён администратору один раз.',
    type: PasswordResetResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Файл cookie с access-токеном недействителен.',
  })
  @ApiForbiddenResponse({
    description: 'Текущий пользователь не является администратором.',
  })
  @ApiNotFoundResponse({ description: 'Пользователь не существует.' })
  async resetPassword(
    @CurrentUser() actor: AuthPrincipal,
    @Param('userId', ParseIntPipe) userId: number,
  ): Promise<PasswordResetResponseDto> {
    const result = await this.administration.resetPassword(
      actor.userId,
      userId,
    );
    return {
      userId: result.user.userId,
      temporaryPassword: result.temporaryPassword,
      temporaryPasswordExpiresAt: result.user.temporaryPasswordExpiresAt!,
    };
  }

  @Post(':userId/reset-mfa')
  @Can(UserAdministrationPolicy, 'resetMfa')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Сбросить MFA пользователя',
    description:
      'Требуется роль администратора; все сессии пользователя будут аннулированы.',
  })
  @ApiParam({
    name: 'userId',
    schema: { type: 'integer', minimum: 1 },
  })
  @ApiNoContentResponse({ description: 'MFA сброшена.' })
  @ApiUnauthorizedResponse({
    description: 'Файл cookie с access-токеном недействителен.',
  })
  @ApiForbiddenResponse({
    description: 'Текущий пользователь не является администратором.',
  })
  @ApiNotFoundResponse({ description: 'Пользователь не существует.' })
  async resetMfa(
    @CurrentUser() actor: AuthPrincipal,
    @Param('userId', ParseIntPipe) userId: number,
  ): Promise<void> {
    await this.administration.resetMfa(actor.userId, userId);
  }
}
