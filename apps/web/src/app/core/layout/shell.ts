import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import {
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { AvatarComponent, ButtonComponent, IconComponent } from '@teamflow/ui';
import { AuthService } from '../auth/auth.service';
import { ThemeToggle } from '../theme/theme-toggle';
import { BrandLogo } from './brand-logo';

/** Frame for every signed-in page: top bar + routed content. */
@Component({
  selector: 'tf-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    ButtonComponent,
    AvatarComponent,
    IconComponent,
    BrandLogo,
    ThemeToggle,
  ],
  template: `
    <header class="topbar">
      <div class="topbar__inner">
        <a class="topbar__brand" routerLink="/" aria-label="TeamFlow home">
          <tf-brand-logo />
        </a>

        <nav class="topbar__nav" aria-label="Main">
          <a
            routerLink="/"
            class="topbar__link"
            routerLinkActive="topbar__link--active"
            [routerLinkActiveOptions]="{ exact: true }"
            ariaCurrentWhenActive="page"
          >
            <tf-icon name="dashboard" />
            Dashboard
          </a>
          <a
            routerLink="/workspaces"
            class="topbar__link"
            routerLinkActive="topbar__link--active"
            ariaCurrentWhenActive="page"
          >
            <tf-icon name="folder" />
            Workspaces
          </a>
        </nav>

        <tf-theme-toggle />

        @if (auth.user(); as user) {
          <div class="topbar__user">
            <tf-avatar [name]="user.name" [size]="32" />
            <div class="topbar__who">
              <span class="topbar__name">{{ user.name }}</span>
              <span class="topbar__email">{{ user.email }}</span>
            </div>
            <tf-button
              variant="ghost"
              size="sm"
              [loading]="signingOut()"
              (click)="logout()"
            >
              <tf-icon name="log-out" />
              <span class="topbar__signout">Sign out</span>
            </tf-button>
          </div>
        }
      </div>
    </header>
    <main class="tf-page">
      <router-outlet />
    </main>
  `,
  styles: `
    .topbar {
      position: sticky;
      top: 0;
      z-index: 5;
      border-bottom: 1px solid var(--tf-color-border);
      background: color-mix(in srgb, var(--tf-color-surface) 85%, transparent);
      backdrop-filter: saturate(180%) blur(12px);
    }
    .topbar__inner {
      display: flex;
      align-items: center;
      gap: 1.5rem;
      max-width: 76rem;
      height: 3.75rem;
      margin: 0 auto;
      padding: 0 1.5rem;
    }
    .topbar__brand {
      display: flex;
      text-decoration: none;
    }
    .topbar__nav {
      display: flex;
      flex: 1;
      gap: 0.25rem;
    }
    .topbar__link {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.375rem 0.75rem;
      border-radius: var(--tf-radius);
      color: var(--tf-color-text-muted);
      font-weight: 500;
      text-decoration: none;
    }
    .topbar__link:hover {
      background: var(--tf-color-surface-hover);
      color: var(--tf-color-text);
      text-decoration: none;
    }
    .topbar__link--active {
      background: var(--tf-color-primary-soft);
      color: var(--tf-color-primary-soft-text);
    }
    .topbar__user {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .topbar__who {
      display: flex;
      flex-direction: column;
      line-height: 1.2;
    }
    .topbar__name {
      font-weight: 600;
      font-size: 0.8125rem;
    }
    .topbar__email {
      color: var(--tf-color-text-muted);
      font-size: 0.75rem;
    }
    @media (max-width: 640px) {
      .topbar__who,
      .topbar__user tf-avatar {
        display: none;
      }
      /* Icon-only on phones; the text stays for screen readers. */
      .topbar__signout {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
      .topbar__inner {
        padding: 0 1rem;
      }
      .topbar__inner {
        gap: 0.75rem;
      }
      .topbar__link {
        padding: 0.375rem 0.5rem;
        font-size: 0;
        gap: 0;
      }
      .topbar__user {
        margin-left: auto;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shell {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly signingOut = signal(false);

  protected logout(): void {
    this.signingOut.set(true);
    this.auth.logout().subscribe({
      complete: () => void this.router.navigateByUrl('/login'),
    });
  }
}
