import { Location } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@teamflow/shared';
import {
  ButtonComponent,
  FormFieldComponent,
  IconComponent,
} from '@teamflow/ui';
import { AuthService } from '../../../core/auth/auth.service';
import { httpErrorMessage } from '../../../core/http-error-message';
import { AuthLayout } from '../auth-layout';

function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const password = group.get('password')?.value as string | undefined;
  const confirm = group.get('confirm')?.value as string | undefined;
  return password === confirm ? null : { mismatch: true };
}

/** Step 2 of a reset: the page the emailed link opens. */
@Component({
  selector: 'tf-reset-password-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    ButtonComponent,
    FormFieldComponent,
    IconComponent,
    AuthLayout,
  ],
  templateUrl: './reset-password.page.html',
  styleUrl: '../auth-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResetPasswordPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly passwordMinLength = PASSWORD_MIN_LENGTH;
  /** The link is `/reset-password#token=…`; null when the link is incomplete. */
  protected readonly token = readToken(
    inject(ActivatedRoute).snapshot.fragment,
  );

  protected readonly showPassword = signal(false);
  protected readonly submitting = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group(
    {
      password: [
        '',
        [
          Validators.required,
          Validators.minLength(PASSWORD_MIN_LENGTH),
          Validators.maxLength(PASSWORD_MAX_LENGTH),
        ],
      ],
      confirm: ['', [Validators.required]],
    },
    { validators: passwordsMatch },
  );

  constructor() {
    // Remove the token from the address bar so it isn't left in view, bookmarked
    // or shared by accident. It is kept in memory until the form is sent.
    if (this.token) {
      inject(Location).replaceState('/reset-password');
    }
  }

  protected passwordError(): string | null {
    const control = this.form.controls.password;
    if (!control.touched || control.valid) {
      return null;
    }
    if (control.hasError('required')) {
      return 'Choose a new password';
    }
    if (control.hasError('minlength')) {
      return `Use at least ${PASSWORD_MIN_LENGTH} characters`;
    }
    return 'Password is too long';
  }

  protected confirmError(): string | null {
    const control = this.form.controls.confirm;
    if (!control.touched) {
      return null;
    }
    if (control.hasError('required')) {
      return 'Type the password again';
    }
    return this.form.hasError('mismatch') ? "Passwords don't match" : null;
  }

  protected submit(): void {
    if (!this.token) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.submitting.set(true);
    this.serverError.set(null);

    this.auth
      .resetPassword({
        token: this.token,
        password: this.form.controls.password.value,
      })
      .subscribe({
        next: () =>
          void this.router.navigate(['/login'], {
            queryParams: { reset: 'done' },
          }),
        error: (error: unknown) => {
          this.submitting.set(false);
          this.serverError.set(
            httpErrorMessage(error, {
              400: 'This reset link is invalid or has expired.',
            }),
          );
        },
      });
  }
}

function readToken(fragment: string | null): string | null {
  const token = new URLSearchParams(fragment ?? '').get('token');
  return token && token.length > 0 ? token : null;
}
