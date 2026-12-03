import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AuthPrincipal } from '../../auth/auth.types.js';
import { AuditContextFactory } from '../../audit/service/audit-context.factory.js';
import { DOCUMENT_KINDS } from '../../customers/customer.types.js';
import { CustomerPolicy } from '../../authorization/policy/customer.policy.js';
import { ACCESS_COOKIE_SECURITY } from '../../openapi/create-openapi-document.js';
import { CustomersService } from '../../customers/service/customers.service.js';
import {
  DocumentFileResponseDto,
  CustomerConsentResponseDto,
} from '../../customers/dto/customer-response.dto.js';
import { CustomerDocumentsService } from '../service/customer-documents.service.js';
import { DOCUMENT_MAX_BYTES } from '../document-format.js';
import {
  UploadCustomerDocumentDto,
  GenerateCustomerConsentDto,
  AttachSignedConsentDto,
  type UploadedCustomerFile,
} from '../dto/document-input.dto.js';

@ApiTags('Документы клиентов')
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@ApiUnauthorizedResponse({ description: 'Требуется вход с MFA.' })
@ApiForbiddenResponse({
  description: 'Недостаточно прав; имперсонация запрещена.',
})
@ApiBadRequestResponse({
  description: 'Неверный тип, размер или принадлежность файла.',
})
@ApiParam({ name: 'id', schema: { type: 'integer', minimum: 1 } })
@Controller('customers/:id')
export class CustomerDocumentsController {
  constructor(
    private readonly documents: CustomerDocumentsService,
    private readonly customers: CustomersService,
    private readonly auditContext: AuditContextFactory,
  ) {}
  @Get('documents')
  @Can(CustomerPolicy, 'documentsRead')
  @ApiOperation({ summary: 'Получить документы клиента' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: [DocumentFileResponseDto],
  })
  async list(@Param('id', ParseIntPipe) id: number) {
    return (await this.customers.get(id)).documents;
  }

  @Post('documents')
  @Header('Cache-Control', 'no-store')
  @Can(CustomerPolicy, 'documentsWrite')
  @ApiOperation({
    summary: 'Загрузить и сохранить оригинал файла',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'kind'],
      properties: {
        file: { type: 'string', format: 'binary' },
        kind: {
          type: 'string',
          enum: [...DOCUMENT_KINDS],
        },
        representativeId: { type: 'integer', minimum: 1 },
      },
    },
  })
  @ApiCreatedResponse({
    description: 'Действие выполнено.',
    type: DocumentFileResponseDto,
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: DOCUMENT_MAX_BYTES,
        files: 1,
        fields: 2,
        fieldSize: 1024,
      },
    }),
  )
  upload(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: UploadCustomerDocumentDto,
    @UploadedFile() file: UploadedCustomerFile | undefined,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    return this.documents.upload(
      id,
      input,
      file,
      this.auditContext.fromUser(user, request.id),
      user,
    );
  }

  @ApiParam({ name: 'fileId', schema: { type: 'string', format: 'uuid' } })
  @Post('documents/:fileId/finalize')
  @Header('Cache-Control', 'no-store')
  @Can(CustomerPolicy, 'documentsWrite')
  @ApiOperation({ summary: 'Повторить завершение сохранения файла' })
  @ApiCreatedResponse({
    description: 'Действие выполнено.',
    type: DocumentFileResponseDto,
  })
  finalize(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    return this.documents.finalizeForUser(
      id,
      fileId,
      this.auditContext.fromUser(user, request.id),
      user,
    );
  }

  @ApiParam({ name: 'fileId', schema: { type: 'string', format: 'uuid' } })
  @Post('documents/:fileId/download')
  @HttpCode(200)
  @Can(CustomerPolicy, 'documentsRead')
  @ApiOperation({ summary: 'Скачать приватный оригинал с аудитом доступа' })
  @ApiOkResponse({
    description: 'Данные получены.',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  async download(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const file = await this.documents.download(
      id,
      fileId,
      this.auditContext.fromUser(user, request.id),
      user,
    );
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(file.bytes, {
      type: file.mime,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.name).replace(/[!'()*]/gu, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    });
  }

  @Get('consents')
  @Can(CustomerPolicy, 'read')
  @ApiOperation({ summary: 'Получить историю согласий' })
  @ApiOkResponse({
    description: 'Данные получены.',
    type: [CustomerConsentResponseDto],
  })
  async consents(@Param('id', ParseIntPipe) id: number) {
    return (await this.customers.get(id)).consents;
  }

  @ApiBody({ type: GenerateCustomerConsentDto })
  @Post('consents')
  @Can(CustomerPolicy, 'generateConsent')
  @ApiOperation({
    summary:
      'Сформировать неизменяемый snapshot согласия по временному шаблону',
  })
  @ApiCreatedResponse({
    description: 'Действие выполнено.',
    type: CustomerConsentResponseDto,
  })
  consent(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: GenerateCustomerConsentDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    return this.documents.generateConsent(
      id,
      input.representativeId,
      this.auditContext.fromUser(user, request.id),
    );
  }

  @ApiParam({ name: 'consentId', schema: { type: 'string', format: 'uuid' } })
  @Post('consents/:consentId/preview')
  @HttpCode(200)
  @Can(CustomerPolicy, 'previewConsent')
  @ApiOperation({ summary: 'Получить печатную форму с аудитом доступа' })
  @ApiOkResponse({
    description: 'Данные получены.',
    content: { 'text/html': { schema: { type: 'string' } } },
  })
  async preview(
    @Param('id', ParseIntPipe) id: number,
    @Param('consentId', ParseUUIDPipe) consentId: string,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const html = await this.documents.consentPreview(
      id,
      consentId,
      this.auditContext.fromUser(user, request.id),
    );
    response.type('text/html');
    return html;
  }

  @ApiBody({ type: AttachSignedConsentDto })
  @ApiParam({ name: 'consentId', schema: { type: 'string', format: 'uuid' } })
  @Post('consents/:consentId/signed-file')
  @Can(CustomerPolicy, 'documentsWrite')
  @ApiOperation({ summary: 'Прикрепить подписанный экземпляр согласия' })
  @ApiCreatedResponse({
    description: 'Действие выполнено.',
    type: CustomerConsentResponseDto,
  })
  attach(
    @Param('id', ParseIntPipe) id: number,
    @Param('consentId', ParseUUIDPipe) consentId: string,
    @Body() input: AttachSignedConsentDto,
    @CurrentUser() user: AuthPrincipal,
    @Req() request: Request,
  ) {
    return this.documents.attachSigned(
      id,
      consentId,
      input.fileId,
      this.auditContext.fromUser(user, request.id),
    );
  }
}
