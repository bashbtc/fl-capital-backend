import { Body, Controller, HttpCode, Post, Res } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { SessionPolicy } from '../../authorization/policy/session.policy.js';
import { RateLimit } from '../../config/rate-limit-policy.decorator.js';
import { AuthCookieService } from '../service/auth-cookie.service.js';
import type { AuthPrincipal } from '../auth.types.js';
import { AuthenticationService } from '../service/authentication.service.js';
import { ChangePasswordDto } from '../dto/change-password.dto.js';
import { CompletePasswordDto } from '../dto/complete-password.dto.js';
import { ACCESS_COOKIE_SECURITY } from '../../openapi/create-openapi-document.js';

@ApiTags('Пароли')
@Controller('auth/password')
export class PasswordController {
  constructor(
    private readonly authentication: AuthenticationService,
    private readonly cookies: AuthCookieService,
  ) {}

  @Public()
  @RateLimit('signIn')
  @Post('complete')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Заменить временный пароль, выданный администратором',
  })
  @ApiBody({ type: CompletePasswordDto })
  @ApiNoContentResponse({ description: 'Пароль заменён.' })
  @ApiBadRequestResponse({
    description: 'Тело запроса содержит недопустимые данные.',
  })
  @ApiUnauthorizedResponse({
    description: 'Временный пароль недействителен или истёк.',
  })
  @ApiConflictResponse({
    description: 'Новый пароль совпадает с текущим.',
  })
  @ApiTooManyRequestsResponse({ description: 'Превышен лимит попыток.' })
  async complete(
    @Body() input: CompletePasswordDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authentication.completeTemporaryPassword(
      input.email,
      input.temporaryPassword,
      input.newPassword,
    );
    this.cookies.clear(response);
  }

  @Can(SessionPolicy, 'authenticated')
  @Post('change')
  @HttpCode(204)
  @ApiOperation({ summary: 'Изменить пароль текущего пользователя' })
  @ApiBody({ type: ChangePasswordDto })
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiNoContentResponse({
    description: 'Пароль изменён, все сессии аннулированы.',
  })
  @ApiBadRequestResponse({
    description: 'Тело запроса содержит недопустимые данные.',
  })
  @ApiUnauthorizedResponse({
    description:
      'Файл cookie с access-токеном или текущий пароль недействителен.',
  })
  @ApiConflictResponse({
    description: 'Новый пароль совпадает с текущим.',
  })
  async change(
    @CurrentUser() user: AuthPrincipal,
    @Body() input: ChangePasswordDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authentication.changePassword(
      user.userId,
      input.currentPassword,
      input.newPassword,
    );
    this.cookies.clear(response);
  }
}
