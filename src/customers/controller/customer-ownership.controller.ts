import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiQuery,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Request } from 'express';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { CustomerPolicy } from '../../authorization/policy/customer.policy.js';
import { ACCESS_COOKIE_SECURITY } from '../../openapi/create-openapi-document.js';
import { CustomerOwnershipService } from '../service/customer-ownership.service.js';
import {
  OwnershipEvidencePageDto,
  OwnershipEvidenceQueryDto,
  OwnershipHistoryDto,
  OwnershipHistoryQueryDto,
  OwnershipRevealDto,
  OwnershipRevisionDto,
  OwnershipSummaryDto,
  SaveOwnershipDto,
} from '../dto/customer-ownership.dto.js';

@ApiTags('Структура владения')
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
@ApiUnauthorizedResponse({ description: 'Требуется вход с MFA.' })
@ApiForbiddenResponse({
  description: 'Недостаточно прав или включена имперсонация.',
})
@ApiNotFoundResponse({ description: 'Клиент или версия не найдены.' })
@Controller('customers/:id/ownership')
export class CustomerOwnershipController {
  constructor(
    private readonly ownership: CustomerOwnershipService,
    private readonly auditContext: AuditContextFactory,
  ) {}

  @Get()
  @Can(CustomerPolicy, 'ownershipRead')
  @ApiOperation({
    summary: 'Получить сводку структуры владения без сведений об участниках',
  })
  @ApiOkResponse({
    type: OwnershipSummaryDto,
    description: 'Сводка структуры владения.',
  })
  summary(@Param('id', ParseIntPipe) id: number) {
    return this.ownership.summary(id);
  }

  @ApiQuery({
    name: 'before',
    required: false,
    schema: { type: 'integer', minimum: 1 },
  })
  @Get('history')
  @Can(CustomerPolicy, 'ownershipRead')
  @ApiOperation({ summary: 'Получить историю версий структуры владения' })
  @ApiOkResponse({
    type: OwnershipHistoryDto,
    description: 'Страница истории версий.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Структура применима только к юридическому лицу.',
  })
  history(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: OwnershipHistoryQueryDto,
  ) {
    return this.ownership.history(id, query.before);
  }

  @Post('revisions/:revision/reveal')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Can(CustomerPolicy, 'ownershipReveal')
  @ApiParam({ name: 'revision', schema: { type: 'integer', minimum: 1 } })
  @ApiOperation({
    summary: 'Раскрыть защищённый снимок структуры владения с аудитом',
  })
  @ApiOkResponse({
    type: OwnershipRevealDto,
    description: 'Содержимое выбранной версии и ссылки на документы.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Структура применима только к юридическому лицу.',
  })
  reveal(
    @Param('id', ParseIntPipe) id: number,
    @Param('revision', ParseIntPipe) revision: number,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    return this.ownership.reveal(
      id,
      revision,
      this.auditContext.fromUser(user, request.id),
    );
  }

  @ApiQuery({
    name: 'before',
    required: false,
    schema: { type: 'string', format: 'uuid' },
  })
  @Post('evidence/reveal')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Can(CustomerPolicy, 'ownershipReveal')
  @ApiOperation({
    summary: 'Раскрыть метаданные защищённых документов о владении с аудитом',
  })
  @ApiOkResponse({
    type: OwnershipEvidencePageDto,
    description: 'Страница метаданных документов о владении.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Структура применима только к юридическому лицу.',
  })
  evidence(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: OwnershipEvidenceQueryDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    return this.ownership.evidence(
      id,
      query.before,
      this.auditContext.fromUser(user, request.id),
    );
  }

  @ApiBody({ type: SaveOwnershipDto })
  @Put()
  @Can(CustomerPolicy, 'ownershipWrite')
  @ApiOperation({
    summary: 'Сохранить новую версию без отдельного решения о проверке',
  })
  @ApiOkResponse({
    type: OwnershipRevisionDto,
    description: 'Метаданные сохранённой версии.',
  })
  @ApiBadRequestResponse({
    description: 'Некорректная структура или документы.',
  })
  @ApiConflictResponse({ description: 'Версия уже изменилась.' })
  @ApiUnprocessableEntityResponse({
    description: 'Структура применима только к юридическому лицу.',
  })
  save(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: SaveOwnershipDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    return this.ownership.save(
      id,
      input,
      this.auditContext.fromUser(user, request.id),
    );
  }
}
