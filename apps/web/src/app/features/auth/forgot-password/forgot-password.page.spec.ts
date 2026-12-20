import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { ForgotPasswordPage } from './forgot-password.page';

describe('ForgotPasswordPage', () => {
  let fixture: ComponentFixture<ForgotPasswordPage>;
  let auth: { requestPasswordReset: jest.Mock };

  beforeEach(async () => {
    auth = { requestPasswordReset: jest.fn() };
    await TestBed.configureTestingModule({
      imports: [ForgotPasswordPage],
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    }).compileComponents();

    fixture = TestBed.createComponent(ForgotPasswordPage);
    fixture.detectChanges();
  });

  function el(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function submitEmail(email: string): void {
    const input = el().querySelector<HTMLInputElement>('#email');
    if (!input) throw new Error('email input not rendered');
    input.value = email;
    input.dispatchEvent(new Event('input'));
    el().querySelector('form')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  it('validates the email before calling the API', () => {
    submitEmail('not-an-email');

    expect(auth.requestPasswordReset).not.toHaveBeenCalled();
    expect(el().textContent).toContain('Enter a valid email address');
  });

  it('shows the same "check your email" message after sending', () => {
    auth.requestPasswordReset.mockReturnValue(of(undefined));

    submitEmail('ann@example.com');

    expect(auth.requestPasswordReset).toHaveBeenCalledWith({
      email: 'ann@example.com',
    });
    expect(el().querySelector('h1')?.textContent).toContain('Check your email');
    expect(el().textContent).toContain(
      'If an account exists for ann@example.com',
    );
  });

  it('lets the user go back and use another address', () => {
    auth.requestPasswordReset.mockReturnValue(of(undefined));
    submitEmail('ann@example.com');

    el().querySelector<HTMLButtonElement>('tf-button button')?.click();
    fixture.detectChanges();

    expect(el().querySelector('#email')).not.toBeNull();
  });

  it('tells the user to slow down when rate limited', () => {
    auth.requestPasswordReset.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 429 })),
    );

    submitEmail('ann@example.com');

    expect(el().querySelector('[role="alert"]')?.textContent).toContain(
      'Too many attempts',
    );
  });
});
