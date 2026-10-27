import { ApiProperty } from '@nestjs/swagger';

export class MfaEnrollmentResponseDto {
  @ApiProperty({
    type: String,
    description:
      'Секрет TOTP в формате Base32 отображается один раз и используется аутентифицированным пользователем для настройки приложения-аутентификатора.',
    readOnly: true,
  })
  secret: string;

  @ApiProperty({
    type: String,
    description:
      'Совместимый с приложениями-аутентификаторами URI otpauth для создания QR-кода.',
    format: 'uri',
    readOnly: true,
  })
  uri: string;
}
