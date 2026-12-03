import { ApiProperty } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';
import { CreateUserDto } from './create-user.dto.js';

export class UpdateUserDto extends CreateUserDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Значение updatedAt из последнего прочитанного профиля.',
  })
  @IsDateString()
  expectedUpdatedAt: string;
}
