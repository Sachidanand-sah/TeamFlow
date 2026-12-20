import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { EMAIL_MAX_LENGTH, PASSWORD_RESET_TTL_MINUTES } from '@teamflow/shared';
import { ButtonComponent, FormFieldComponent } from '@teamflow/ui';
import { AuthService } from '../../../core/auth/auth.service';
import { httpErrorMessage } from '../../../core/http-error-message';
import { AuthLayout } from '../auth-layout';

/** Step 1 of a reset: enter your email, get a link. */
@Component({
  selector: 'tf-forgot-password-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    ButtonComponent,
    FormFieldComponent,
    AuthLayout,
  ],
  templateUrl: './forgot-password.page.html',
  styleUrl: '../auth-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForgotPasswordPage {
  private readonly auth = inject(AuthService);

  protected readonly ttlMinutes = PASSWORD_RESET_TTL_MINUTES;

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: [
      // Carried over from the sign-in form via navigation state (not the URL, so
      // the address doesn't end up in browser history or server logs).
      emailFromNavigation(inject(Router)),
      [
        Validators.required,
        Validators.email,
        Validators.maxLength(EMAIL_MAX_LENGTH),
      ],
    ],
  });
  protected readonly submitting = signal(false);
  protected readonly serverError = signal<string | null>(null);
  /** The address the link was sent to; switches the page to "check your inbox". */
  protected readonly sentTo = signal<string | null>(null);

  protected emailError(): string | null {
    const control = this.form.controls.email;
    if (!control.touched || control.valid) {
      return null;
    }
    if (control.hasError('required')) {
      return 'Email is required';
    }
    if (control.hasError('email')) {
      return 'Enter a valid email address';
    }
    return 'Value is too long';
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.submitting.set(true);
    this.serverError.set(null);
    const { email } = this.form.getRawValue();

    this.auth.requestPasswordReset({ email }).subscribe({
      next: () => {
        this.submitting.set(false);
        this.sentTo.set(email);
      },
      error: (error: unknown) => {
        this.submitting.set(false);
        this.serverError.set(httpErrorMessage(error));
      },
    });
  }

  protected tryAgain(): void {
    this.sentTo.set(null);
  }
}

function emailFromNavigation(router: Router): string {
  const email: unknown = router.currentNavigation()?.extras.state?.['email'];
  return typeof email === 'string' ? email : '';
}
