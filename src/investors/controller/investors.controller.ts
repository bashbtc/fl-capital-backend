import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  ApiTags,
  ApiBody,
  ApiQuery,
  ApiCookieAuth,
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiParam,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiUnauthorizedResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { CustomerPolicy } from '../../authorization/policy/customer.policy.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { ACCESS_COOKIE_SECURITY } from '../../openapi/create-openapi-document.js';
import { InvestorsService } from '../service/investors.service.js';
import {
  CreateInvestorTestDto,
  CompleteInvestorTestDto,
  ChangeInvestorQualificationDto,
  GenerateInvestorDocumentDto,
  AttachInvestorScanDto,
  InvestorAttemptVersionDto,
  ListInvestorTestsDto,
  InvestorSummaryDto,
  InvestorTestPageDto,
  InvestorTestDetailDto,
  InvestorDocumentDto,
  InvestorPreviewDto,
} from '../dto/investor.dto.js';
@ApiTags('Квалификация инвестора')
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@ApiParam({ name: 'id', type: Number, description: 'ID клиента.' })
@ApiBadRequestResponse({ description: 'Некорректная дата, версия или скан.' })
@ApiUnauthorizedResponse({ description: 'Необходим вход с MFA.' })
@ApiForbiddenResponse({
  description: 'Нужны права администратора; имперсонация запрещена.',
})
@ApiConflictResponse({
  description:
    'Устаревшая версия, завершённая попытка или конфликт повторного запроса.',
})
@ApiNotFoundResponse({ description: 'Клиент, попытка или документ не найден.' })
@ApiUnprocessableEntityResponse({
  description: 'Не применимо к организации или недостаточно данных клиента.',
})
@Controller('customers/:id/investor')
export class InvestorsController {
  constructor(
    private readonly investors: InvestorsService,
    private readonly context: AuditContextFactory,
  ) {}
  @Header('Cache-Control', 'no-store')
  @Get()
  @Can(CustomerPolicy, 'read')
  @ApiOperation({
    summary: 'Статус инвестора, автор, время присвоения и календарный объём',
  })
  @ApiOkResponse({ type: InvestorSummaryDto, description: 'Данные получены.' })
  summary(@Param('id', ParseIntPipe) id: number): Promise<InvestorSummaryDto> {
    return this.investors.summary(id);
  }
  @Header('Cache-Control', 'no-store')
  @Get('tests')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({ summary: 'История попыток без паспортных значений' })
  @ApiOkResponse({ type: InvestorTestPageDto, description: 'Данные получены.' })
  @ApiQuery({ name: 'cursor', required: false, type: String, maxLength: 300 })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    minimum: 1,
    maximum: 50,
    default: 20,
  })
  list(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: ListInvestorTestsDto,
  ): Promise<InvestorTestPageDto> {
    return this.investors.list(id, query);
  }
  @Header('Cache-Control', 'no-store')
  @Post('tests')
  @Can(CustomerPolicy, 'investorGenerate')
  @ApiOperation({
    summary:
      'Сохранить новую попытку с восемью вопросами для письменных ответов',
  })
  @ApiCreatedResponse({
    type: InvestorTestDetailDto,
    description: 'Действие выполнено.',
  })
  @ApiBody({ type: CreateInvestorTestDto })
  create(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: CreateInvestorTestDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ): Promise<InvestorTestDetailDto> {
    return this.investors.create(
      id,
      input,
      this.context.fromUser(user, request.id),
    );
  }
  @Header('Cache-Control', 'no-store')
  @Get('tests/:attemptId')
  @Can(CustomerPolicy, 'read')
  @ApiParam({ name: 'attemptId', type: String, format: 'uuid' })
  @ApiOperation({
    summary: 'Документы, сканы и ручное решение выбранной попытки',
  })
  @ApiOkResponse({
    type: InvestorTestDetailDto,
    description: 'Данные получены.',
  })
  detail(
    @Param('id', ParseIntPipe) id: number,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
  ): Promise<InvestorTestDetailDto> {
    return this.investors.detail(id, attemptId);
  }
  @Header('Cache-Control', 'no-store')
  @Post('tests/:attemptId/documents')
  @Can(CustomerPolicy, 'investorGenerate')
  @ApiParam({ name: 'attemptId', type: String, format: 'uuid' })
  @ApiOperation({ summary: 'Сформировать печатный экземпляр по шаблону' })
  @ApiCreatedResponse({
    type: InvestorDocumentDto,
    description: 'Действие выполнено.',
  })
  @ApiBody({ type: GenerateInvestorDocumentDto })
  generate(
    @Param('id', ParseIntPipe) id: number,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() input: GenerateInvestorDocumentDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ): Promise<InvestorDocumentDto> {
    return this.investors.generate(
      id,
      attemptId,
      input,
      this.context.fromUser(user, request.id),
    );
  }
  @Header('Cache-Control', 'no-store')
  @Post('documents/:documentId/preview')
  @HttpCode(200)
  @Can(CustomerPolicy, 'investorPreview')
  @ApiParam({ name: 'documentId', type: String, format: 'uuid' })
  @ApiOperation({
    summary: 'Раскрыть сохранённый HTML после записи аудита доступа',
  })
  @ApiOkResponse({ type: InvestorPreviewDto, description: 'Данные получены.' })
  async preview(
    @Param('id', ParseIntPipe) id: number,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ): Promise<InvestorPreviewDto> {
    return {
      html: await this.investors.preview(
        id,
        documentId,
        this.context.fromUser(user, request.id),
      ),
    };
  }
  @Header('Cache-Control', 'no-store')
  @Post('tests/:attemptId/attachments')
  @Can(CustomerPolicy, 'investorWrite')
  @ApiParam({ name: 'attemptId', type: String, format: 'uuid' })
  @ApiOperation({ summary: 'Прикрепить доступный оригинал скана к попытке' })
  @ApiCreatedResponse({
    type: InvestorTestDetailDto,
    description: 'Действие выполнено.',
  })
  @ApiBody({ type: AttachInvestorScanDto })
  attach(
    @Param('id', ParseIntPipe) id: number,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() input: AttachInvestorScanDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ): Promise<InvestorTestDetailDto> {
    return this.investors.attach(
      id,
      attemptId,
      input,
      this.context.fromUser(user, request.id),
    );
  }
  @Header('Cache-Control', 'no-store')
  @Delete('tests/:attemptId/attachments/:attachmentId')
  @Can(CustomerPolicy, 'investorWrite')
  @ApiParam({ name: 'attemptId', type: String, format: 'uuid' })
  @ApiParam({ name: 'attachmentId', type: String, format: 'uuid' })
  @ApiOperation({ summary: 'Мягко убрать ошибочную связь скана черновика' })
  @ApiOkResponse({
    type: InvestorTestDetailDto,
    description: 'Данные получены.',
  })
  @ApiBody({ type: InvestorAttemptVersionDto })
  unlink(
    @Param('id', ParseIntPipe) id: number,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Body() input: InvestorAttemptVersionDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ): Promise<InvestorTestDetailDto> {
    return this.investors.unlink(
      id,
      attemptId,
      attachmentId,
      input.attemptVersion,
      this.context.fromUser(user, request.id),
    );
  }
  @Header('Cache-Control', 'no-store')
  @Post('tests/:attemptId/complete')
  @Can(CustomerPolicy, 'investorWrite')
  @ApiParam({ name: 'attemptId', type: String, format: 'uuid' })
  @ApiOperation({
    summary:
      'Сохранить ручную галочку и завершить попытку без автоматической оценки',
  })
  @ApiCreatedResponse({
    type: InvestorTestDetailDto,
    description: 'Действие выполнено.',
  })
  @ApiBody({ type: CompleteInvestorTestDto })
  complete(
    @Param('id', ParseIntPipe) id: number,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() input: CompleteInvestorTestDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ): Promise<InvestorTestDetailDto> {
    return this.investors.complete(
      id,
      attemptId,
      input,
      this.context.fromUser(user, request.id),
    );
  }
  @Header('Cache-Control', 'no-store')
  @Post('tests/:attemptId/cancel')
  @Can(CustomerPolicy, 'investorWrite')
  @ApiParam({ name: 'attemptId', type: String, format: 'uuid' })
  @ApiOperation({ summary: 'Отменить черновик без изменения квалификации' })
  @ApiCreatedResponse({
    type: InvestorTestDetailDto,
    description: 'Действие выполнено.',
  })
  @ApiBody({ type: InvestorAttemptVersionDto })
  cancel(
    @Param('id', ParseIntPipe) id: number,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() input: InvestorAttemptVersionDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ): Promise<InvestorTestDetailDto> {
    return this.investors.cancel(
      id,
      attemptId,
      input.attemptVersion,
      this.context.fromUser(user, request.id),
    );
  }
  @Header('Cache-Control', 'no-store')
  @Patch('qualification')
  @Can(CustomerPolicy, 'investorWrite')
  @ApiOperation({
    summary:
      'Исправить текущий ручной статус с сохранением предыдущего решения в истории',
  })
  @ApiOkResponse({ type: InvestorSummaryDto, description: 'Данные получены.' })
  @ApiBody({ type: ChangeInvestorQualificationDto })
  change(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: ChangeInvestorQualificationDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ): Promise<InvestorSummaryDto> {
    return this.investors.change(
      id,
      input,
      this.context.fromUser(user, request.id),
    );
  }
}
