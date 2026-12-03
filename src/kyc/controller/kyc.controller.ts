import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Query,
  Req,
  Header,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  ApiTags,
  ApiCookieAuth,
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiQuery,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiUnauthorizedResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiBody,
  ApiServiceUnavailableResponse,
  ApiParam,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { CustomerPolicy } from '../../authorization/policy/customer.policy.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { ACCESS_COOKIE_SECURITY } from '../../openapi/create-openapi-document.js';
import { KycService } from '../service/kyc.service.js';
import {
  StartKycDto,
  ResolveKycDto,
  KycCheckDto,
  KycPageDto,
  KycReportDto,
  KycExchangePageDto,
  KycExchangeRevealDto,
} from '../dto/kyc.dto.js';

@ApiTags('Проверки Beorg')
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@ApiParam({ name: 'customerId', type: Number, description: 'ID клиента.' })
@ApiBadRequestResponse({ description: 'Неверные поля или скан паспорта.' })
@ApiUnauthorizedResponse({ description: 'Требуется вход с MFA.' })
@ApiForbiddenResponse({
  description: 'Требуется право администратора; имперсонация запрещена.',
})
@ApiConflictResponse({
  description: 'Версия устарела или проверка уже выполняется.',
})
@ApiNotFoundResponse({ description: 'Запись не найдена.' })
@ApiServiceUnavailableResponse({
  description:
    'Интеграция отключена, недоступна или не разрешена тарифом Beorg.',
})
@Controller('customers/:customerId/kyc')
export class KycController {
  constructor(
    private readonly kyc: KycService,
    private readonly context: AuditContextFactory,
  ) {}
  @Get()
  @Can(CustomerPolicy, 'review')
  @Header('Cache-Control', 'no-store')
  @ApiQuery({ name: 'personId', type: Number, required: true })
  @ApiQuery({ name: 'cursor', required: false, type: String, maxLength: 300 })
  @ApiOperation({
    summary: 'Получить историю проверок Beorg без персональных значений',
  })
  @ApiOkResponse({
    type: KycPageDto,
    description: 'История попыток без персональных значений.',
  })
  list(
    @Param('customerId', ParseIntPipe) id: number,
    @Query('personId', ParseIntPipe) personId: number,
    @Query('cursor') cursor?: string,
  ): Promise<KycPageDto> {
    return this.kyc.list(id, personId, cursor);
  }
  @Post()
  @Can(CustomerPolicy, 'review')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Поставить паспорт в очередь Beorg; итоговый KYC остаётся ручным',
  })
  @ApiCreatedResponse({
    type: KycCheckDto,
    description: 'Попытка создана и поставлена в очередь.',
  })
  @ApiBody({ type: StartKycDto })
  start(
    @Param('customerId', ParseIntPipe) id: number,
    @Body() input: StartKycDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() request: Request,
  ): Promise<KycCheckDto> {
    return this.kyc.start(
      id,
      input,
      this.context.fromUser(principal, request.id),
    );
  }
  @Post(':checkId/reveal')
  @ApiParam({ name: 'checkId', type: String, description: 'ID попытки Beorg.' })
  @Can(CustomerPolicy, 'beorgReveal')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Раскрыть значения отчёта Beorg с записью access audit',
  })
  @ApiCreatedResponse({
    type: KycReportDto,
    description: 'Данные отчёта раскрыты с записью аудита доступа.',
  })
  reveal(
    @Param('customerId', ParseIntPipe) id: number,
    @Param('checkId', ParseUUIDPipe) checkId: string,
    @CurrentUser() principal: AuthPrincipal,
    @Req() request: Request,
  ): Promise<KycReportDto> {
    return this.kyc.reveal(
      id,
      checkId,
      this.context.fromUser(principal, request.id),
    );
  }
  @Get(':checkId/responses')
  @ApiParam({ name: 'checkId', type: String, description: 'ID попытки Beorg.' })
  @Can(CustomerPolicy, 'review')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'История всех ответов Beorg без паспортных значений',
  })
  @ApiQuery({ name: 'cursor', required: false, type: String, maxLength: 300 })
  @ApiOkResponse({
    type: KycExchangePageDto,
    description: 'Метаданные ответов выбранной попытки.',
  })
  responses(
    @Param('customerId', ParseIntPipe) id: number,
    @Param('checkId', ParseUUIDPipe) checkId: string,
    @Query('cursor') cursor?: string,
  ): Promise<KycExchangePageDto> {
    return this.kyc.exchanges(id, checkId, cursor);
  }

  @Post(':checkId/responses/:exchangeId/reveal')
  @ApiParam({ name: 'checkId', type: String, description: 'ID попытки Beorg.' })
  @ApiParam({
    name: 'exchangeId',
    type: String,
    description: 'ID сохранённого ответа.',
  })
  @Can(CustomerPolicy, 'beorgReveal')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Раскрыть оригинальный ответ Beorg с записью access audit',
  })
  @ApiCreatedResponse({
    type: KycExchangeRevealDto,
    description: 'Исходный ответ раскрыт с записью аудита доступа.',
  })
  revealResponse(
    @Param('customerId', ParseIntPipe) id: number,
    @Param('checkId', ParseUUIDPipe) checkId: string,
    @Param('exchangeId', ParseUUIDPipe) exchangeId: string,
    @CurrentUser() principal: AuthPrincipal,
    @Req() request: Request,
  ): Promise<KycExchangeRevealDto> {
    return this.kyc.revealExchange(
      id,
      checkId,
      exchangeId,
      this.context.fromUser(principal, request.id),
    );
  }

  @Post(':checkId/resolve')
  @ApiParam({ name: 'checkId', type: String, description: 'ID попытки Beorg.' })
  @Can(CustomerPolicy, 'review')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'Подтвердить разбор неизвестного исхода отправки перед новым запуском',
  })
  @ApiCreatedResponse({
    type: KycCheckDto,
    description: 'Разбор отправки подтверждён; разрешена новая явная попытка.',
  })
  @ApiBody({ type: ResolveKycDto })
  resolve(
    @Param('customerId', ParseIntPipe) id: number,
    @Param('checkId', ParseUUIDPipe) checkId: string,
    @Body() _input: ResolveKycDto,
    @CurrentUser() principal: AuthPrincipal,
    @Req() request: Request,
  ): Promise<KycCheckDto> {
    return this.kyc.resolve(
      id,
      checkId,
      this.context.fromUser(principal, request.id),
    );
  }
}
