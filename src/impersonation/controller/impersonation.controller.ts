import { Body, Controller, Delete, HttpCode, Post, Req } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  ApiProperty,
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { IsInt, Min, Max } from 'class-validator';
import type { Request } from 'express';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import {
  AuthenticationResponseDto,
  authenticationResponse,
} from '../../auth/dto/authentication-response.dto.js';
import { UserAdministrationPolicy } from '../../authorization/policy/user-administration.policy.js';
import { SessionPolicy } from '../../authorization/policy/session.policy.js';
import { ACCESS_COOKIE_SECURITY } from '../../openapi/create-openapi-document.js';
import { ImpersonationAccess } from '../impersonation.js';
import { ImpersonationService } from '../service/impersonation.service.js';

export class StartImpersonationDto {
  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: 2147483647,
    description: 'ID обычного пользователя, от имени которого начнётся работа.',
  })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  targetUserId: number;
}

@ApiTags('Имперсонация')
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@Controller('auth/impersonation')
export class ImpersonationController {
  constructor(private readonly impersonation: ImpersonationService) {}

  @Post()
  @HttpCode(200)
  @Can(UserAdministrationPolicy, 'impersonate')
  @ImpersonationAccess('control')
  @ApiOperation({
    summary: 'Начать работу от имени обычного пользователя',
    description:
      'Требуется действующий вход администратора с MFA. Причина и повторный TOTP не запрашиваются. Режим действует не более 15 минут и не продлевается при обновлении токена. Пароли, MFA, управление пользователями и отзыв сеансов в этом режиме недоступны.',
  })
  @ApiBody({ type: StartImpersonationDto })
  @ApiOkResponse({
    type: AuthenticationResponseDto,
    description:
      'Возвращён эффективный пользователь и реальная identity администратора.',
  })
  @ApiBadRequestResponse({
    description: 'Недопустимый ID или дополнительные поля.',
  })
  @ApiUnauthorizedResponse({ description: 'Действующий вход отсутствует.' })
  @ApiForbiddenResponse({
    description: 'Недостаточно прав или целевая учётная запись недоступна.',
  })
  @ApiConflictResponse({ description: 'Сначала завершите текущий режим.' })
  async start(
    @CurrentUser() user: AuthPrincipal,
    @Body() input: StartImpersonationDto,
    @Req() request: Request,
  ): Promise<AuthenticationResponseDto> {
    return authenticationResponse(
      await this.impersonation.start(
        user,
        input.targetUserId,
        request.id as string,
      ),
    );
  }

  @Delete()
  @HttpCode(204)
  @Can(SessionPolicy, 'authenticated')
  @ImpersonationAccess('control')
  @ApiOperation({
    summary: 'Завершить имперсонацию и вернуться в собственный аккаунт',
    description:
      'Исходная сессия администратора сохраняется. Повторный выход идемпотентен. Истечение срока и отзыв режима требуют явного возвращения.',
  })
  @ApiNoContentResponse({
    description:
      'Режим завершён; следующий /auth/me вернёт собственный аккаунт.',
  })
  @ApiUnauthorizedResponse({
    description: 'Исходная сессия больше не действует.',
  })
  async end(
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ): Promise<void> {
    await this.impersonation.end(user, request.id as string);
  }
}
