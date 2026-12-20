/**
 * Auth API contracts shared by apps/api and apps/web.
 * Keep this file framework-free: no NestJS, Angular or class-validator imports.
 */

/** Password policy, shared so the Angular form validates exactly like the API. */
export const PASSWORD_MIN_LENGTH = 12;
/** Upper bound protects the server: hashing a multi-megabyte "password" is a cheap DoS. */
export const PASSWORD_MAX_LENGTH = 128;
export const NAME_MAX_LENGTH = 100;
/** RFC 5321 limit for an email address. */
export const EMAIL_MAX_LENGTH = 254;

/** Public view of a user. Never contains the password hash. */
export interface UserDto {
  id: string;
  email: string;
  name: string;
  /** ISO 8601 timestamp. */
  createdAt: string;
}

export interface RegisterRequest {
  email: string;
  name: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

/**
 * Returned by register, login and refresh. The refresh token is NOT in the body:
 * it is set as an httpOnly cookie so JavaScript (and therefore XSS) cannot read it.
 */
export interface AuthResponse {
  accessToken: string;
  /** Access token lifetime in seconds. */
  expiresIn: number;
  user: UserDto;
}

/** How long a password-reset link stays valid. Shown in the email and the UI. */
export const PASSWORD_RESET_TTL_MINUTES = 30;

/** Step 1: "email me a reset link". The response is the same whether or not the account exists. */
export interface ForgotPasswordRequest {
  email: string;
}

/** Step 2: set a new password with the single-use token from the emailed link. */
export interface ResetPasswordRequest {
  token: string;
  password: string;
}
