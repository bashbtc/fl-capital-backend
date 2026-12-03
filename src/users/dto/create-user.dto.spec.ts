import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateUserDto } from './create-user.dto.js';

const valid = {
  firstName: 'Анна',
  middleName: 'Сергеевна',
  lastName: 'Миронова',
  email: 'test@example.com',
  roleCode: 'user',
};
describe('CreateUserDto', () => {
  it.each(['firstName', 'middleName', 'lastName'] as const)(
    'requires and bounds %s independently',
    async (field) => {
      for (const value of [undefined, '', '   ', 'a'.repeat(81)]) {
        const errors = await validate(
          plainToInstance(CreateUserDto, { ...valid, [field]: value }),
        );
        expect(errors.some((error) => error.property === field)).toBe(true);
      }
    },
  );
  it('normalizes Unicode names and preserves valid complete input', async () => {
    const dto = plainToInstance(CreateUserDto, {
      ...valid,
      firstName: '  Ａｎｎａ  Мария  ',
    });
    expect(dto.firstName).toBe('Anna Мария');
    expect(await validate(dto)).toEqual([]);
  });
});
