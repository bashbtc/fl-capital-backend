import { ValidationPipe } from '@nestjs/common';
import { requestValidationError } from '../../errors/application-error.js';
import {
  CreateCustomerDto,
  UpdateCustomerDto,
  CustomerIdentityInputDto,
} from './customer-input.dto.js';

describe('customer input DTO validation', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    stopAtFirstError: true,
    exceptionFactory: requestValidationError,
  });
  const valid = {
    customerType: 'individual',
    firstName: 'Иван',
    middleName: 'Иванович',
    lastName: 'Проверяемый',
    email: 'local@example.com',
    phone: '+7 (999) 123-45-67',
    telegram: '@customer_test',
    inn: '001234567890',
  };

  it('uses the actual date validator name to return a semantic date issue', async () => {
    await expect(
      pipe.transform(
        {
          version: 1,
          documentTypeId: 1,
          birthDate: '2026-02-30',
          citizenship: 'Россия',
          address: 'Тестовый адрес',
          number: '123456',
          issuedAt: '2020-01-01',
          issuedBy: 'Тестовый орган',
          issuingCountry: 'Россия',
        },
        { type: 'body', metatype: CustomerIdentityInputDto },
      ),
    ).rejects.toMatchObject({
      code: 'validation_failed',
      issues: [{ field: 'birthDate', code: 'invalid_date' }],
    });
  });

  it.each([
    '-------',
    '+7 (---)',
    '123456',
    '1234567890123456',
    '+7abc1234567',
    '12+3456789',
    '+711111111111111',
    '+71111111111',
    '+37529123456',
    '+4420794600189',
    '+999123456789',
    '1234567',
    '+123456789012345',
  ])(
    'rejects invalid phone %s with a readable Russian field error',
    async (phone) => {
      await expect(
        pipe.transform(
          { ...valid, phone },
          { type: 'body', metatype: CreateCustomerDto },
        ),
      ).rejects.toMatchObject({
        code: 'validation_failed',
        issues: [{ field: 'phone', code: 'invalid_format' }],
      });
    },
  );
  it.each([
    ['+7 (999) 123-45-67', '+79991234567'],
    ['+7 771 123-45-67', '+77711234567'],
    ['+375 (29) 123-45-67', '+375291234567'],
    ['+998 90 123 45 67', '+998901234567'],
    ['+44 20 7946 0018', '+442079460018'],
    ['+1 (213) 373-4253', '+12133734253'],
    ['+49 30 123456', '+4930123456'],
  ])(
    'accepts and normalizes national-plan-valid international phone %s',
    async (phone, expected) => {
      await expect(
        pipe.transform(
          { ...valid, phone },
          { type: 'body', metatype: CreateCustomerDto },
        ),
      ).resolves.toMatchObject({ phone: expected });
    },
  );
  it.each([
    ['RU', '+77711234567'],
    ['KZ', '+79991234567'],
    ['US', '+14165551234'],
  ])(
    'rejects a number outside explicitly selected phone country %s',
    async (phoneCountry, phone) => {
      await expect(
        pipe.transform(
          { ...valid, phoneCountry, phone },
          { type: 'body', metatype: CreateCustomerDto },
        ),
      ).rejects.toMatchObject({
        code: 'validation_failed',
        issues: [{ field: 'phone', code: 'invalid_format' }],
      });
    },
  );
  it.each([
    ['RU', '8 (999) 123-45-67', '+79991234567'],
    ['KZ', '8 (771) 123-45-67', '+77711234567'],
    ['GB', '020 7946 0018', '+442079460018'],
  ])(
    'accepts national input only with explicit %s context',
    async (phoneCountry, phone, expected) => {
      await expect(
        pipe.transform(
          { ...valid, phoneCountry, phone },
          { type: 'body', metatype: CreateCustomerDto },
        ),
      ).resolves.toMatchObject({ phone: expected, phoneCountry });
    },
  );
  it('returns semantic email and INN issues without regex messages or submitted values', async () => {
    await expect(
      pipe.transform(
        { ...valid, email: 'not-a-mail', inn: '12345abc' },
        { type: 'body', metatype: CreateCustomerDto },
      ),
    ).rejects.toMatchObject({
      code: 'validation_failed',
      issues: expect.arrayContaining([
        { field: 'email', code: 'invalid_email' },
        { field: 'inn', code: 'invalid_format' },
      ]),
    });
  });
  it('applies the same validation to partial edits', async () => {
    await expect(
      pipe.transform(
        { version: 1, phone: '-------' },
        { type: 'body', metatype: UpdateCustomerDto },
      ),
    ).rejects.toMatchObject({
      code: 'validation_failed',
      issues: [{ field: 'phone', code: 'invalid_format' }],
    });
    await expect(
      pipe.transform(
        { version: 1, email: '  Local@Example.COM  ' },
        { type: 'body', metatype: UpdateCustomerDto },
      ),
    ).resolves.toMatchObject({ email: 'local@example.com' });
  });
});
