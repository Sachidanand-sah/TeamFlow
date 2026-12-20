import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { ResetPasswordPage } from './reset-password.page';

const TOKEN = 'abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';

describe('ResetPasswordPage', () => {
  let fixture: ComponentFixture<ResetPasswordPage>;
  let auth: { resetPassword: jest.Mock };
  let location: { replaceState: jest.Mock };

  async function setup(fragment: string | null): Promise<void> {
    auth = { resetPassword: jest.fn() };
    location = { replaceState: jest.fn() };
    await TestBed.configureTestingModule({
      imports: [ResetPasswordPage],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: Location, useValue: location },
        { provide: ActivatedRoute, useValue: { snapshot: { fragment } } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ResetPasswordPage);
    fixture.detectChanges();
  }

  function el(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function fill(password: string, confirm: string): void {
    for (const [id, value] of [
      ['#password', password],
      ['#confirm', confirm],
    ]) {
      const input = el().querySelector<HTMLInputElement>(id);
      if (!input) throw new Error(`${id} not rendered`);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    el().querySelector('form')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  it('explains an incomplete link when there is no token', async () => {
    await setup(null);

    expect(el().querySelector('h1')?.textContent).toContain(
      'This link is incomplete',
    );
    expect(el().querySelector('form')).toBeNull();
    expect(location.replaceState).not.toHaveBeenCalled();
  });

  it('removes the token from the address bar', async () => {
    await setup(`token=${TOKEN}`);

    expect(location.replaceState).toHaveBeenCalledWith('/reset-password');
  });

  it('requires matching passwords that meet the policy', async () => {
    await setup(`token=${TOKEN}`);

    fill('short', 'different');

    expect(auth.resetPassword).not.toHaveBeenCalled();
    expect(el().textContent).toContain('Use at least 12 characters');
    expect(el().textContent).toContain("Passwords don't match");
  });

  it('sends the token with the new password, then goes to sign in', async () => {
    await setup(`token=${TOKEN}`);
    auth.resetPassword.mockReturnValue(of(undefined));
    const navigate = jest
      .spyOn(TestBed.inject(Router), 'navigate')
      .mockResolvedValue(true);

    fill('a-brand-new-password', 'a-brand-new-password');

    expect(auth.resetPassword).toHaveBeenCalledWith({
      token: TOKEN,
      password: 'a-brand-new-password',
    });
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { reset: 'done' },
    });
  });

  it('offers a new link when the token was rejected', async () => {
    await setup(`token=${TOKEN}`);
    auth.resetPassword.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 400 })),
    );

    fill('a-brand-new-password', 'a-brand-new-password');

    const alert = el().querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(
      'This reset link is invalid or has expired.',
    );
    expect(alert?.querySelector('a')?.getAttribute('href')).toBe(
      '/forgot-password',
    );
  });
});
