import { DOCUMENT } from '@angular/common';
import {
  computed,
  DestroyRef,
  effect,
  inject,
  Injectable,
  signal,
} from '@angular/core';

export type ThemePreference = 'light' | 'dark' | 'system';
export type Theme = 'light' | 'dark';

/** Must match the inline script in index.html, which applies the theme before first paint. */
export const THEME_STORAGE_KEY = 'tf-theme';

function isPreference(value: string | null): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

/**
 * Light / dark / follow-the-OS theme.
 *
 * The resolved theme is written to `<html data-theme="...">`; styles.scss swaps
 * every design token from that one attribute, so no component knows about themes.
 * The preference is a harmless UI setting, so localStorage is fine here (tokens
 * never go there).
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly window = this.document.defaultView;
  // Optional chaining on matchMedia too: some environments (jsdom) lack it.
  private readonly media = this.window?.matchMedia?.(
    '(prefers-color-scheme: dark)',
  );

  readonly preference = signal<ThemePreference>(this.readPreference());
  private readonly systemDark = signal(this.media?.matches ?? false);

  readonly theme = computed<Theme>(() => {
    const preference = this.preference();
    if (preference === 'system') {
      return this.systemDark() ? 'dark' : 'light';
    }
    return preference;
  });

  constructor() {
    const onSystemChange = (event: MediaQueryListEvent) =>
      this.systemDark.set(event.matches);
    this.media?.addEventListener('change', onSystemChange);
    inject(DestroyRef).onDestroy(() =>
      this.media?.removeEventListener('change', onSystemChange),
    );

    effect(() => this.apply(this.theme()));
  }

  setPreference(preference: ThemePreference): void {
    try {
      this.window?.localStorage.setItem(THEME_STORAGE_KEY, preference);
    } catch {
      // Private mode or storage disabled: the choice still applies for this visit.
    }
    this.withTransition(() => this.preference.set(preference));
  }

  private apply(theme: Theme): void {
    const root = this.document.documentElement;
    root.dataset['theme'] = theme;
    root.style.colorScheme = theme;
  }

  /** Cross-fades the switch where the View Transitions API exists; instant elsewhere. */
  private withTransition(change: () => void): void {
    const reduceMotion = this.window?.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    if (reduceMotion || !this.document.startViewTransition) {
      change();
      return;
    }
    this.document.startViewTransition(() => {
      change();
      // Signals update the DOM in the effect above; apply now so the "after" snapshot is right.
      this.apply(this.theme());
    });
  }

  private readPreference(): ThemePreference {
    try {
      const stored =
        this.window?.localStorage.getItem(THEME_STORAGE_KEY) ?? null;
      return isPreference(stored) ? stored : 'system';
    } catch {
      return 'system';
    }
  }
}
