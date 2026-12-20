import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IconComponent, IconName } from '@teamflow/ui';
import { ThemePreference, ThemeService } from './theme.service';

interface ThemeOption {
  value: ThemePreference;
  label: string;
  icon: IconName;
}

const OPTIONS: ThemeOption[] = [
  { value: 'light', label: 'Light theme', icon: 'sun' },
  { value: 'dark', label: 'Dark theme', icon: 'moon' },
  { value: 'system', label: 'Match system theme', icon: 'monitor' },
];

/** Segmented Light / Dark / System switch. A radio group, so arrow keys work too. */
@Component({
  selector: 'tf-theme-toggle',
  imports: [IconComponent],
  template: `
    <div class="toggle" role="radiogroup" aria-label="Colour theme">
      @for (option of options; track option.value) {
        <button
          type="button"
          role="radio"
          class="toggle__option"
          [class.toggle__option--active]="theme.preference() === option.value"
          [attr.aria-checked]="theme.preference() === option.value"
          [attr.aria-label]="option.label"
          [attr.title]="option.label"
          [attr.tabindex]="theme.preference() === option.value ? 0 : -1"
          (click)="theme.setPreference(option.value)"
          (keydown)="onKeydown($event)"
        >
          <tf-icon [name]="option.icon" [size]="15" />
        </button>
      }
    </div>
  `,
  styles: `
    .toggle {
      display: inline-flex;
      gap: 2px;
      padding: 3px;
      border: 1px solid var(--tf-color-border);
      border-radius: 999px;
      background: var(--tf-color-surface-2);
    }
    .toggle__option {
      display: grid;
      place-items: center;
      width: 1.875rem;
      height: 1.625rem;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--tf-color-text-muted);
      cursor: pointer;
      transition:
        background-color 150ms ease,
        color 150ms ease,
        box-shadow 150ms ease;
    }
    .toggle__option:hover {
      color: var(--tf-color-text);
    }
    .toggle__option--active {
      background: var(--tf-color-surface);
      color: var(--tf-color-primary);
      box-shadow: var(--tf-shadow-sm);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ThemeToggle {
  protected readonly theme = inject(ThemeService);
  protected readonly options = OPTIONS;

  /** Radio-group keyboard pattern: arrows move and select. */
  protected onKeydown(event: KeyboardEvent): void {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (step === 0) {
      return;
    }
    event.preventDefault();
    const current = OPTIONS.findIndex(
      (o) => o.value === this.theme.preference(),
    );
    const next = OPTIONS[(current + step + OPTIONS.length) % OPTIONS.length];
    this.theme.setPreference(next.value);
    const group = (event.currentTarget as HTMLElement).parentElement;
    group
      ?.querySelectorAll<HTMLButtonElement>('button')
      [OPTIONS.indexOf(next)]?.focus();
  }
}
