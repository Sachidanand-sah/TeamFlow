import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  ResetPasswordRequest,
} from '@teamflow/shared';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

/** Issued tokens are 43 characters; the cap just rejects junk early. */
const TOKEN_MAX_LENGTH = 128;

export class ResetPasswordDto implements ResetPasswordRequest {
  @IsString()
  @IsNotEmpty()
  @MaxLength(TOKEN_MAX_LENGTH)
  token!: string;

  // Same policy as registration: a reset must not be a way around it.
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  password!: string;
}
