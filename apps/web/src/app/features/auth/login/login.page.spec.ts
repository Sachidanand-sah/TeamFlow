import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
  Router,
} from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { LoginPage } from './login.page';

describe('LoginPage', () => {
  let fixture: ComponentFixture<LoginPage>;
  let auth: { login: jest.Mock };
  let returnUrl: string | null;
  let reset: string | null;

  async function create(): Promise<void> {
    fixture = TestBed.createComponent(LoginPage);
    fixture.detectChanges();
  }

  beforeEach(async () => {
    auth = { login: jest.fn() };
    returnUrl = null;
    reset = null;

    await TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        {
          provide: ActivatedRoute,
          // A getter, so each component instance sees the params set for its test.
          useFactory: () => ({
            snapshot: {
              get queryParamMap() {
                return convertToParamMap({
                  ...(returnUrl ? { returnUrl } : {}),
                  ...(reset ? { reset } : {}),
                });
              },
            },
          }),
        },
      ],
    }).compileComponents();

    await create();
  });

  function el(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function fill(email: string, password: string): void {
    const emailInput = el().querySelector<HTMLInputElement>('#email');
    const passwordInput = el().querySelector<HTMLInputElement>('#password');
    if (!emailInput || !passwordInput) throw new Error('inputs not rendered');
    emailInput.value = email;
    emailInput.dispatchEvent(new Event('input'));
    passwordInput.value = password;
    passwordInput.dispatchEvent(new Event('input'));
  }

  function submit(): void {
    el().querySelector('form')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  it('shows validation errors and does not call the API for an empty form', () => {
    submit();

    expect(auth.login).not.toHaveBeenCalled();
    expect(el().textContent).toContain('Email is required');
    expect(el().textContent).toContain('Password is required');
  });

  it('signs in and navigates home', () => {
    auth.login.mockReturnValue(of({ id: 'user-1' }));
    const navigate = jest
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);

    fill('ann@example.com', 'secret-password');
    submit();

    expect(auth.login).toHaveBeenCalledWith({
      email: 'ann@example.com',
      password: 'secret-password',
    });
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('shows a generic message for wrong credentials', () => {
    auth.login.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 401 })),
    );

    fill('ann@example.com', 'wrong-password');
    submit();

    expect(el().querySelector('[role="alert"]')?.textContent).toContain(
      'Invalid email or password.',
    );
  });

  it('tells the user to slow down when rate limited', () => {
    auth.login.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 429 })),
    );

    fill('ann@example.com', 'any-password');
    submit();

    expect(el().textContent).toContain('Too many attempts');
  });

  it('links to the forgot-password page', () => {
    const link = el().querySelector('a[tf-field-action]');

    expect(link?.textContent).toContain('Forgot password?');
    expect(link?.getAttribute('href')).toBe('/forgot-password');
  });

  it('uses the autocomplete hints password managers look for', () => {
    expect(el().querySelector('#email')?.getAttribute('autocomplete')).toBe(
      'username',
    );
    expect(el().querySelector('#password')?.getAttribute('autocomplete')).toBe(
      'current-password',
    );
  });

  it('confirms a successful password reset', async () => {
    reset = 'done';
    await create();

    expect(el().querySelector('[role="status"]')?.textContent).toContain(
      'Your password has been changed',
    );
  });
});
