import {
  Body,
  Controller,
  HttpCode,
  Post,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { CurrentUser, MfaService } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { SessionPolicy } from '../../authorization/policy/session.policy.js';
import { AuthCookieService } from '../service/auth-cookie.service.js';
import type { AuthPrincipal } from '../auth.types.js';
import { AuthenticationService } from '../service/authentication.service.js';
import { TotpCodeDto } from '../dto/totp-code.dto.js';
import { MfaEnrollmentResponseDto } from '../dto/mfa-enrollment-response.dto.js';
import { ACCESS_COOKIE_SECURITY } from '../../openapi/create-openapi-document.js';
import { RateLimit } from '../../config/rate-limit-policy.decorator.js';

@ApiTags('MFA')
@Controller('auth/mfa')
export class MfaController {
  constructor(
    private readonly mfa: MfaService,
    private readonly authentication: AuthenticationService,
    private readonly cookies: AuthCookieService,
  ) {}

  @Can(SessionPolicy, 'mfaEnrollment')
  @RateLimit('mfaSetup')
  @Post('enroll')
  @ApiOperation({ summary: 'Начать настройку приложения-аутентификатора' })
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiCreatedResponse({
    description:
      'Секрет и URI для настройки приложения-аутентификатора созданы.',
    type: MfaEnrollmentResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Файл cookie с access-токеном недействителен.',
  })
  enroll(
    @CurrentUser() user: AuthPrincipal,
  ): Promise<MfaEnrollmentResponseDto> {
    return this.mfa.enroll(String(user.userId), user.email);
  }

  @Can(SessionPolicy, 'mfaEnrollment')
  @RateLimit('mfaSetup')
  @Post('confirm')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Подтвердить настройку приложения-аутентификатора',
    description: 'Успешное подтверждение аннулирует все существующие сессии.',
  })
  @ApiBody({ type: TotpCodeDto })
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiNoContentResponse({ description: 'MFA включена.' })
  @ApiBadRequestResponse({
    description: 'Тело запроса содержит недопустимые данные.',
  })
  @ApiUnauthorizedResponse({
    description: 'Файл cookie с access-токеном или код TOTP недействителен.',
  })
  async confirm(
    @CurrentUser() user: AuthPrincipal,
    @Body() input: TotpCodeDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    if (!(await this.mfa.confirm(String(user.userId), input.code))) {
      throw new UnauthorizedException('Invalid code');
    }

    await this.authentication.invalidateForMfaChange(user.userId);
    this.cookies.clear(response);
  }
}
