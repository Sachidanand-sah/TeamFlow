import { EMAIL_MAX_LENGTH, ForgotPasswordRequest } from '@teamflow/shared';
import { IsEmail, MaxLength } from 'class-validator';

export class ForgotPasswordDto implements ForgotPasswordRequest {
  @IsEmail()
  @MaxLength(EMAIL_MAX_LENGTH)
  email!: string;
}
