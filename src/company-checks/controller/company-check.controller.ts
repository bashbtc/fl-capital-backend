import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { CustomerPolicy } from '../../authorization/policy/customer.policy.js';
import { ACCESS_COOKIE_SECURITY } from '../../openapi/create-openapi-document.js';
import {
  CompanyCallRevealDto,
  CompanyCallsPageDto,
  CompanyCheckDto,
  CompanyCheckPageQueryDto,
  CompanyCheckRevealDto,
  CompanyChecksPageDto,
  StartCompanyCheckDto,
} from '../dto/company-check.dto.js';
import { CompanyCheckService } from '../service/company-check.service.js';

function id(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 2147483647)
    throw new BadRequestException();
  return value;
}

const cursor = {
  name: 'cursor',
  required: false,
  description: 'Позиция следующей страницы истории.',
  schema: { type: 'integer', minimum: 1, maximum: 2147483647 },
};
const limit = {
  name: 'limit',
  required: false,
  description: 'Размер страницы.',
  schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
};
const checkIdParam = {
  name: 'checkId',
  schema: { type: 'integer', minimum: 1, maximum: 2147483647 },
};

@ApiTags('Контур.Фокус')
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@ApiParam({
  name: 'customerId',
  schema: { type: 'integer', minimum: 1, maximum: 2147483647 },
})
@ApiBadRequestResponse({ description: 'Некорректные реквизиты запроса.' })
@ApiUnauthorizedResponse({ description: 'Требуется вход с MFA.' })
@ApiForbiddenResponse({
  description: 'Недостаточно прав или включена имперсонация.',
})
@ApiNotFoundResponse({ description: 'Клиент, попытка или ответ не найдены.' })
@Controller('customers/:customerId/company-checks')
export class CompanyCheckController {
  constructor(
    private readonly checks: CompanyCheckService,
    private readonly audit: AuditContextFactory,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Can(CustomerPolicy, 'companyCheckAccess')
  @ApiQuery(cursor)
  @ApiQuery(limit)
  @ApiOperation({ summary: 'Получить историю попыток Контур.Фокуса' })
  @ApiOkResponse({
    type: CompanyChecksPageDto,
    description: 'Страница истории без защищённых сведений.',
  })
  list(
    @Param('customerId', ParseIntPipe) customerId: number,
    @Query() query: CompanyCheckPageQueryDto,
  ) {
    return this.checks.list(id(customerId), query);
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  @Can(CustomerPolicy, 'companyCheckAccess')
  @ApiBody({ type: StartCompanyCheckDto })
  @ApiOperation({ summary: 'Поставить проверку российского юрлица в очередь' })
  @ApiCreatedResponse({
    type: CompanyCheckDto,
    description: 'Попытка зарегистрирована.',
  })
  @ApiConflictResponse({
    description:
      'Версия устарела, уже есть активная попытка или изменена повторная команда.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Интеграция отключена или неприменима.',
  })
  start(
    @Param('customerId', ParseIntPipe) customerId: number,
    @Body() input: StartCompanyCheckDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.checks.start(
      id(customerId),
      input,
      this.audit.fromUser(user, req.id),
    );
  }

  @Get(':checkId')
  @Header('Cache-Control', 'no-store')
  @Can(CustomerPolicy, 'companyCheckAccess')
  @ApiParam(checkIdParam)
  @ApiOperation({ summary: 'Получить техническое состояние попытки' })
  @ApiOkResponse({
    type: CompanyCheckDto,
    description: 'Техническое состояние и статусы методов.',
  })
  detail(
    @Param('customerId', ParseIntPipe) customerId: number,
    @Param('checkId', ParseIntPipe) checkId: number,
  ) {
    return this.checks.detail(id(customerId), id(checkId));
  }

  @Post(':checkId/reveal')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Can(CustomerPolicy, 'companyCheckReveal')
  @ApiParam(checkIdParam)
  @ApiOperation({
    summary: 'Раскрыть отчёт и совпадение реквизитов с аудитом доступа',
  })
  @ApiOkResponse({
    type: CompanyCheckRevealDto,
    description: 'Защищённый отчёт и снимок карточки.',
  })
  @ApiConflictResponse({ description: 'Данных для отчёта пока нет.' })
  reveal(
    @Param('customerId', ParseIntPipe) customerId: number,
    @Param('checkId', ParseIntPipe) checkId: number,
    @CurrentUser() user: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.checks.reveal(
      id(customerId),
      id(checkId),
      this.audit.fromUser(user, req.id),
    );
  }

  @Get(':checkId/requests')
  @Header('Cache-Control', 'no-store')
  @Can(CustomerPolicy, 'companyCheckAccess')
  @ApiParam(checkIdParam)
  @ApiQuery(cursor)
  @ApiQuery(limit)
  @ApiOperation({
    summary: 'Получить журнал запросов и повторов без исходных ответов',
  })
  @ApiOkResponse({
    type: CompanyCallsPageDto,
    description: 'Страница технического журнала вызовов.',
  })
  requests(
    @Param('customerId', ParseIntPipe) customerId: number,
    @Param('checkId', ParseIntPipe) checkId: number,
    @Query() query: CompanyCheckPageQueryDto,
  ) {
    return this.checks.requests(id(customerId), id(checkId), query);
  }

  @Post(':checkId/requests/:requestId/reveal')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Can(CustomerPolicy, 'companyCheckReveal')
  @ApiParam(checkIdParam)
  @ApiParam({
    name: 'requestId',
    schema: { type: 'integer', minimum: 1, maximum: 2147483647 },
  })
  @ApiOperation({
    summary: 'Раскрыть один очищенный ответ провайдера с аудитом',
  })
  @ApiOkResponse({
    type: CompanyCallRevealDto,
    description: 'Наблюдаемый технический исход и сохранённый текст ответа.',
  })
  response(
    @Param('customerId', ParseIntPipe) customerId: number,
    @Param('checkId', ParseIntPipe) checkId: number,
    @Param('requestId', ParseIntPipe) requestId: number,
    @CurrentUser() user: AuthPrincipal,
    @Req() req: Request,
  ) {
    return this.checks.response(
      id(customerId),
      id(checkId),
      id(requestId),
      this.audit.fromUser(user, req.id),
    );
  }
}
