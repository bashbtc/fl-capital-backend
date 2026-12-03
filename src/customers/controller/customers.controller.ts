import { CustomerHistoryService } from '../service/customer-history.service.js';
import { ApplicationErrorResponseDto } from '../../errors/http-error.js';
import {
  Body,
  Delete,
  HttpCode,
  ParseUUIDPipe,
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Param,
  ParseIntPipe,
  Query,
  Req,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  ApiTags,
  ApiCookieAuth,
  ApiOperation,
  ApiBody,
  ApiQuery,
  ApiParam,
  ApiOkResponse,
  ApiNoContentResponse,
  ApiCreatedResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { CustomerPolicy } from '../../authorization/policy/customer.policy.js';
import { ACCESS_COOKIE_SECURITY } from '../../openapi/create-openapi-document.js';
import { CustomersService } from '../service/customers.service.js';
import {
  CreateCustomerDto,
  UpdateCustomerDto,
  ListCustomersDto,
  RepresentativeInputDto,
  UpdateRepresentativeDto,
  BankAccountInputDto,
  UpdateBankAccountDto,
  CustomerQuestionnaireDto,
  CustomerNoteInputDto,
  CustomerIdentityInputDto,
  CustomerReviewInputDto,
  CustomerWalletInputDto,
  CustomerVersionDto,
  CustomerActivityQueryDto,
  CustomerPersonContextDto,
} from '../dto/customer-input.dto.js';
import {
  CustomerHistoryRevealDto,
  CustomerDetailResponseDto,
  CustomerPageResponseDto,
  CustomerPersonResponseDto,
  CustomerBankAccountResponseDto,
  CustomerQuestionnaireResponseDto,
  CustomerNoteResponseDto,
  CustomerNotePageResponseDto,
  CustomerIdentityDocumentResponseDto,
  CustomerReviewResponseDto,
  CustomerWalletResponseDto,
  CustomerReadinessDto,
  CustomerActivityPageDto,
  CustomerConfigurationResponseDto,
} from '../dto/customer-response.dto.js';
@ApiTags('Клиенты')
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@ApiUnauthorizedResponse({ description: 'Требуется вход с MFA.' })
@ApiForbiddenResponse({
  description: 'Требуется право администратора; имперсонация запрещена.',
})
@ApiBadRequestResponse({
  description: 'Неверные поля или принадлежность вложенной записи.',
})
@ApiConflictResponse({
  description: 'Запись уже существует или версия устарела.',
})
@ApiNotFoundResponse({ description: 'Запись не найдена.' })
@Controller('customers')
export class CustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly auditContext: AuditContextFactory,
    private readonly history: CustomerHistoryService,
  ) {}

  @Get('')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({ summary: 'Получить клиентов' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerPageResponseDto,
  })
  @ApiQuery({ name: 'search', required: false, type: String, maxLength: 200 })
  @ApiQuery({
    name: 'type',
    required: false,
    enum: ['individual', 'self_employed', 'entrepreneur', 'company'],
  })
  @ApiQuery({
    name: 'sort',
    required: false,
    enum: ['createdAt', 'name'],
    schema: { default: 'createdAt' },
  })
  @ApiQuery({
    name: 'direction',
    required: false,
    enum: ['asc', 'desc'],
    schema: { default: 'desc' },
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    schema: { minimum: 1, default: 1 },
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    schema: { minimum: 1, maximum: 100, default: 25 },
  })
  async list(@Query() query: ListCustomersDto) {
    return this.customers.list(query);
  }

  @Get('configuration')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({
    summary: 'Получить доступные виды документов и версию шаблона',
  })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerConfigurationResponseDto,
  })
  async configuration() {
    return this.customers.configuration();
  }

  @Post('')
  @Can(CustomerPolicy, 'write')
  @ApiOperation({ summary: 'Создать клиента' })
  @ApiCreatedResponse({
    description: 'Действие выполнено.',
    type: CustomerDetailResponseDto,
  })
  @ApiBody({ type: CreateCustomerDto })
  @ApiBadRequestResponse({
    description: 'Проверьте выделенные поля.',
    type: ApplicationErrorResponseDto,
  })
  async create(
    @Body() input: CreateCustomerDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    const context = this.auditContext.fromUser(user, request.id);
    return this.customers.create(input, context);
  }

  @Get(':id')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({ summary: 'Получить карточку клиента' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerDetailResponseDto,
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async get(@Param('id', ParseIntPipe) id: number) {
    return this.customers.get(id);
  }

  @Patch(':id')
  @Can(CustomerPolicy, 'write')
  @ApiOperation({ summary: 'Изменить карточку клиента' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerDetailResponseDto,
  })
  @ApiBody({ type: UpdateCustomerDto })
  @ApiBadRequestResponse({
    description: 'Проверьте выделенные поля.',
    type: ApplicationErrorResponseDto,
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: UpdateCustomerDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    const context = this.auditContext.fromUser(user, request.id);
    return this.customers.update(id, input, context);
  }

  @Get(':id/representatives')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({ summary: 'Получить представителей' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: [CustomerPersonResponseDto],
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async representatives(@Param('id', ParseIntPipe) id: number) {
    return (await this.customers.get(id)).persons;
  }

  @Post(':id/representatives')
  @Can(CustomerPolicy, 'write')
  @ApiOperation({ summary: 'Добавить представителя' })
  @ApiCreatedResponse({
    description: 'Действие выполнено.',
    type: CustomerPersonResponseDto,
  })
  @ApiBody({ type: RepresentativeInputDto })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async addRepresentative(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: RepresentativeInputDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    const context = this.auditContext.fromUser(user, request.id);
    return this.customers.addRepresentative(id, input, context);
  }

  @Patch(':id/representatives/:personId')
  @Can(CustomerPolicy, 'write')
  @ApiOperation({ summary: 'Изменить представителя' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerPersonResponseDto,
  })
  @ApiBody({ type: UpdateRepresentativeDto })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  @ApiParam({ name: 'personId', schema: { type: 'integer', minimum: 1 } })
  async updateRepresentative(
    @Param('id', ParseIntPipe) id: number,
    @Param('personId', ParseIntPipe) personId: number,
    @Body() input: UpdateRepresentativeDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    const context = this.auditContext.fromUser(user, request.id);
    return this.customers.updateRepresentative(id, personId, input, context);
  }

  @Get(':id/bank-accounts')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({ summary: 'Получить банковские реквизиты' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: [CustomerBankAccountResponseDto],
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async bankAccounts(@Param('id', ParseIntPipe) id: number) {
    return (await this.customers.get(id)).bankAccounts;
  }

  @Post(':id/bank-accounts')
  @Can(CustomerPolicy, 'write')
  @ApiOperation({ summary: 'Добавить банковские реквизиты' })
  @ApiCreatedResponse({
    description: 'Действие выполнено.',
    type: CustomerBankAccountResponseDto,
  })
  @ApiBody({ type: BankAccountInputDto })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async addBankAccount(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: BankAccountInputDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    const context = this.auditContext.fromUser(user, request.id);
    return this.customers.bankAccount(id, input, context);
  }

  @Patch(':id/bank-accounts/:accountId')
  @Can(CustomerPolicy, 'write')
  @ApiOperation({ summary: 'Изменить банковские реквизиты' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerBankAccountResponseDto,
  })
  @ApiBody({ type: UpdateBankAccountDto })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  @ApiParam({ name: 'accountId', schema: { type: 'integer', minimum: 1 } })
  async updateBankAccount(
    @Param('id', ParseIntPipe) id: number,
    @Param('accountId', ParseIntPipe) accountId: number,
    @Body() input: UpdateBankAccountDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    const context = this.auditContext.fromUser(user, request.id);
    return this.customers.bankAccount(id, input, context, accountId);
  }

  @Get(':id/questionnaire')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({ summary: 'Получить анкету' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerQuestionnaireResponseDto,
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async questionnaire(@Param('id', ParseIntPipe) id: number) {
    return (await this.customers.get(id)).questionnaire;
  }

  @Put(':id/questionnaire')
  @Can(CustomerPolicy, 'write')
  @ApiOperation({ summary: 'Сохранить анкету' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerQuestionnaireResponseDto,
  })
  @ApiBody({ type: CustomerQuestionnaireDto })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async saveQuestionnaire(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: CustomerQuestionnaireDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    const context = this.auditContext.fromUser(user, request.id);
    return this.customers.questionnaire(id, input, context);
  }

  @Get(':id/notes')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({ summary: 'Получить комментарии' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerNotePageResponseDto,
  })
  @ApiQuery({ name: 'cursor', required: false, type: String, maxLength: 1024 })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    schema: { minimum: 1, maximum: 100, default: 25 },
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async notes(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: CustomerActivityQueryDto,
  ) {
    return this.customers.notes(id, query);
  }

  @Post(':id/notes')
  @Can(CustomerPolicy, 'write')
  @ApiOperation({ summary: 'Добавить комментарий' })
  @ApiCreatedResponse({
    description: 'Действие выполнено.',
    type: CustomerNoteResponseDto,
  })
  @ApiBody({ type: CustomerNoteInputDto })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async addNote(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: CustomerNoteInputDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    const context = this.auditContext.fromUser(user, request.id);
    return this.customers.addNote(id, input.text, context);
  }

  @Get(':id/persons/:personId/identity-document')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({ summary: 'Получить маску документа' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerIdentityDocumentResponseDto,
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  @ApiParam({ name: 'personId', schema: { type: 'integer', minimum: 1 } })
  async identity(
    @Param('id', ParseIntPipe) id: number,
    @Param('personId', ParseIntPipe) personId: number,
  ) {
    return this.customers.identity(id, personId);
  }

  @Put(':id/persons/:personId/identity-document')
  @Can(CustomerPolicy, 'piiWrite')
  @ApiOperation({ summary: 'Сохранить новую ревизию документа' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerIdentityDocumentResponseDto,
  })
  @ApiBody({ type: CustomerIdentityInputDto })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  @ApiParam({ name: 'personId', schema: { type: 'integer', minimum: 1 } })
  async saveIdentity(
    @Param('id', ParseIntPipe) id: number,
    @Param('personId', ParseIntPipe) personId: number,
    @Body() input: CustomerIdentityInputDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    const context = this.auditContext.fromUser(user, request.id);
    return this.customers.updateIdentity(id, personId, input, context);
  }

  @Post(':id/persons/:personId/identity-document/reveal')
  @Can(CustomerPolicy, 'piiRead')
  @ApiOperation({ summary: 'Раскрыть реквизиты с аудитом доступа' })
  @ApiCreatedResponse({
    description: 'Действие выполнено.',
    type: CustomerIdentityInputDto,
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  @ApiParam({ name: 'personId', schema: { type: 'integer', minimum: 1 } })
  async reveal(
    @Param('id', ParseIntPipe) id: number,
    @Param('personId', ParseIntPipe) personId: number,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    const context = this.auditContext.fromUser(user, request.id);
    return this.customers.reveal(id, personId, context);
  }

  @Get(':id/reviews')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({ summary: 'Получить историю проверок' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: [CustomerReviewResponseDto],
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async reviews(@Param('id', ParseIntPipe) id: number) {
    return (await this.customers.get(id)).reviews;
  }

  @Post(':id/reviews')
  @Can(CustomerPolicy, 'review')
  @ApiOperation({ summary: 'Сохранить ручное решение администратора' })
  @ApiCreatedResponse({
    description: 'Действие выполнено.',
    type: CustomerReviewResponseDto,
  })
  @ApiBody({ type: CustomerReviewInputDto })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async review(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: CustomerReviewInputDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    const context = this.auditContext.fromUser(user, request.id);
    return this.customers.review(id, input, context);
  }

  @Get(':id/wallets')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({ summary: 'Получить кошельки' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: [CustomerWalletResponseDto],
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async wallets(@Param('id', ParseIntPipe) id: number) {
    return (await this.customers.get(id)).wallets;
  }

  @Post(':id/wallets')
  @Can(CustomerPolicy, 'write')
  @ApiOperation({ summary: 'Добавить кошелёк' })
  @ApiCreatedResponse({
    description: 'Действие выполнено.',
    type: CustomerWalletResponseDto,
  })
  @ApiBody({ type: CustomerWalletInputDto })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async addWallet(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: CustomerWalletInputDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    const context = this.auditContext.fromUser(user, request.id);
    return this.customers.addWallet(id, input, context);
  }

  @Delete(':id/wallets/:walletId')
  @HttpCode(204)
  @Can(CustomerPolicy, 'write')
  @ApiOperation({ summary: 'Мягко удалить кошелёк клиента' })
  @ApiNoContentResponse({ description: 'Кошелёк удалён.' })
  @ApiBody({ type: CustomerVersionDto })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  @ApiParam({ name: 'walletId', schema: { type: 'integer', minimum: 1 } })
  async deleteWallet(
    @Param('id', ParseIntPipe) id: number,
    @Param('walletId', ParseIntPipe) walletId: number,
    @Body() input: CustomerVersionDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    await this.customers.deleteWallet(
      id,
      walletId,
      input.version,
      this.auditContext.fromUser(user, request.id),
    );
  }

  @Post(':id/activity/:eventId/reveal')
  @HttpCode(200)
  @Can(CustomerPolicy, 'historyReveal')
  @ApiOperation({
    summary:
      'Раскрыть зашифрованные изменения; сам доступ фиксируется в аудите',
  })
  @ApiOkResponse({
    type: CustomerHistoryRevealDto,
    description: 'Исторические изменения раскрыты.',
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  @ApiParam({ name: 'eventId', schema: { type: 'string', format: 'uuid' } })
  async revealHistory(
    @Param('id', ParseIntPipe) id: number,
    @Param('eventId', new ParseUUIDPipe()) eventId: string,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    return this.history.reveal(
      id,
      eventId,
      this.auditContext.fromUser(user, request.id),
    );
  }

  @Get(':id/readiness')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({ summary: 'Проверить готовность выбранного субъекта' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerReadinessDto,
  })
  @ApiQuery({
    name: 'representativeId',
    required: false,
    type: Number,
    schema: { minimum: 1 },
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async readiness(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: CustomerPersonContextDto,
  ) {
    return this.customers.readiness(id, query.representativeId);
  }

  @Get(':id/activity')
  @Can(CustomerPolicy, 'historyRead')
  @ApiOperation({ summary: 'Получить общий аудит клиента' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: CustomerActivityPageDto,
  })
  @ApiQuery({ name: 'cursor', required: false, type: String, maxLength: 1024 })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    schema: { minimum: 1, maximum: 100, default: 25 },
  })
  @ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
  async activity(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: CustomerActivityQueryDto,
  ) {
    return this.customers.activity(id, query);
  }
}
