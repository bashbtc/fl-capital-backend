import { ApiProperty } from '@nestjs/swagger';
import type { AuthenticationMethod } from '../../auth/authentication-method.js';
import { AUTHENTICATION_METHODS } from '../../auth/authentication-method.js';
import {
  SESSION_DEVICE_TYPES,
  type SessionDeviceType,
} from '../session-device-type.js';

export class SessionLocationResponseDto {
  @ApiProperty({
    type: String,
    nullable: true,
    minLength: 2,
    maxLength: 2,
    example: 'DE',
  })
  countryCode: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Berlin' })
  region: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Berlin' })
  city: string | null;
}

export class SessionClientResponseDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Chrome 140',
  })
  browser: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'macOS 15' })
  os: string | null;

  @ApiProperty({
    type: String,
    enum: SESSION_DEVICE_TYPES,
  })
  deviceType: SessionDeviceType;
}

export class SessionSignInSummaryResponseDto {
  @ApiProperty({ type: String, nullable: true })
  ipAddress: string | null;

  @ApiProperty({ type: SessionLocationResponseDto })
  location: SessionLocationResponseDto;
}

export class SessionResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: Boolean })
  current: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  signedInAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  lastSeenAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt: Date;

  @ApiProperty({ type: SessionSignInSummaryResponseDto })
  signIn: SessionSignInSummaryResponseDto;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Нормализованный доверенный адрес клиента.',
  })
  ipAddress: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastIpChangedAt: Date | null;

  @ApiProperty({ type: SessionLocationResponseDto })
  location: SessionLocationResponseDto;

  @ApiProperty({ type: SessionClientResponseDto })
  client: SessionClientResponseDto;

  @ApiProperty({
    type: [String],
    enum: AUTHENTICATION_METHODS,
    example: ['pwd', 'mfa'],
  })
  authenticationMethods: AuthenticationMethod[];
}
