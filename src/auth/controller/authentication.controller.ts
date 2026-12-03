import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  CurrentUser,
  Public,
  type AuthenticationTypes,
} from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { SessionPolicy } from '../../authorization/policy/session.policy.js';
import { RateLimit } from '../../config/rate-limit-policy.decorator.js';
import { AuthCookieService } from '../service/auth-cookie.service.js';
import type { AuthPrincipal } from '../auth.types.js';
import { AuthenticationService } from '../service/authentication.service.js';
import { SignInDto } from '../dto/sign-in.dto.js';
import {
  AuthenticationResponseDto,
  authenticationResponse,
} from '../dto/authentication-response.dto.js';
import { ImpersonationService } from '../../impersonation/service/impersonation.service.js';
import { ImpersonationAccess } from '../../impersonation/impersonation.js';
import { AuthError } from '../auth.errors.js';
import {
  ACCESS_COOKIE_SECURITY,
  REFRESH_COOKIE_SECURITY,
} from '../../openapi/create-openapi-document.js';

@ApiTags('Аутентификация')
@Controller('auth')
export class AuthenticationController {
  constructor(
    private readonly authentication: AuthenticationService,
    private readonly cookies: AuthCookieService,
    private readonly impersonation: ImpersonationService,
  ) {}

  @Public()
  @RateLimit('signIn')
  @Post('sign-in')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Войти по email и паролю с TOTP, если он настроен',
    description:
      'Учётная запись без подтверждённого TOTP получает сессию только с access-токеном, доступную исключительно для настройки MFA. Полностью аутентифицированная сессия получает cookie с access- и refresh-токенами.',
  })
  @ApiBody({ type: SignInDto })
  @ApiOkResponse({
    description:
      'Вход выполнен; cookie аутентификации установлены в соответствии с состоянием MFA.',
    type: AuthenticationResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Тело запроса содержит недопустимые данные.',
  })
  @ApiUnauthorizedResponse({
    description:
      'Учётные данные или обязательный второй фактор недействительны.',
  })
  @ApiConflictResponse({
    description: 'Сначала необходимо заменить действующий временный пароль.',
  })
  @ApiTooManyRequestsResponse({
    description: 'Превышен лимит попыток входа.',
  })
  @ApiServiceUnavailableResponse({
    description: 'Хранилище данных аутентификации недоступно.',
  })
  async signIn(
    @Body() input: SignInDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthenticationResponseDto> {
    const issued = await this.authentication.signIn(
      input.email,
      input.password,
      input.totpCode,
      { ipAddress: request.ip, userAgent: request.get('user-agent') },
    );
    if (issued.mfaEnrollmentRequired) {
      this.cookies.setAccessOnly(response, issued.tokens);
    } else {
      this.cookies.set(response, issued.tokens, issued.familyExpiresAt);
    }
    return authenticationResponse(issued.principal);
  }

  @Public()
  @RateLimit('refresh')
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ summary: 'Обновить refresh-токен и выдать новые cookie' })
  @ApiCookieAuth(REFRESH_COOKIE_SECURITY)
  @ApiOkResponse({
    description: 'Токены обновлены; установлены новые cookie аутентификации.',
    type: AuthenticationResponseDto,
  })
  @ApiUnauthorizedResponse({
    description:
      'Файл cookie с refresh-токеном отсутствует, недействителен, истёк или отозван.',
  })
  @ApiTooManyRequestsResponse({
    description: 'Превышен лимит обновлений токена.',
  })
  @ApiServiceUnavailableResponse({
    description: 'Хранилище данных аутентификации недоступно.',
  })
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthenticationResponseDto> {
    const refreshToken = this.cookies.refresh(request);

    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token is required');
    }

    let issued;
    try {
      issued = await this.authentication.refresh(refreshToken, {
        ipAddress: request.ip,
        userAgent: request.get('user-agent'),
      });
    } catch (error) {
      if (
        error instanceof AuthError &&
        error.code === 'mfa_enrollment_required'
      ) {
        this.cookies.clear(response);
      }
      throw error;
    }
    this.cookies.set(response, issued.tokens, issued.familyExpiresAt);
    return authenticationResponse(
      await this.impersonation.resolve(
        issued.principal,
        'identity',
        request.id as string,
      ),
    );
  }

  @Public()
  @Post('sign-out')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Выйти из системы в текущем браузере',
    description:
      'Файл cookie с refresh-токеном необязателен. Операция остаётся идемпотентной, если файл cookie отсутствует, недействителен или уже отозван.',
  })
  @ApiNoContentResponse({ description: 'Локальные cookie удалены.' })
  async signOut(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authentication.signOut(
      this.cookies.refresh(request),
      this.cookies.access(request),
      request.id as string,
    );
    this.cookies.clear(response);
  }

  @Can(SessionPolicy, 'authenticated')
  @Post('sign-out-all')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Выйти из системы на всех устройствах текущего пользователя',
  })
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiNoContentResponse({ description: 'Все сессии входа аннулированы.' })
  @ApiUnauthorizedResponse({
    description: 'Файл cookie с access-токеном недействителен.',
  })
  async signOutAll(
    @CurrentUser() user: AuthenticationTypes['user'],
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authentication.signOutAll(user.userId);
    this.cookies.clear(response);
  }

  @Can(SessionPolicy, 'sessionIdentity')
  @Get('me')
  @ImpersonationAccess('identity')
  @ApiOperation({
    summary: 'Получить данные текущего аутентифицированного пользователя',
  })
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOkResponse({
    description: 'Данные текущего аутентифицированного пользователя.',
    type: AuthenticationResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Файл cookie с access-токеном недействителен.',
  })
  current(@CurrentUser() user: AuthPrincipal): AuthenticationResponseDto {
    return authenticationResponse(user);
  }
}
