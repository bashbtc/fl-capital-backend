import { UnauthorizedException } from '@nestjs/common';

export class MfaEnrollmentRequiredException extends UnauthorizedException {
  constructor() {
    super({
      message: 'MFA enrollment is required',
      errorCode: 'mfa_enrollment_required',
    });
  }
}
