import { TestBed } from '@angular/core/testing';
import { THEME_STORAGE_KEY, ThemeService } from './theme.service';

/** A controllable stand-in for window.matchMedia (jsdom has none). */
function mockMatchMedia(dark: boolean) {
  const listeners: ((event: MediaQueryListEvent) => void)[] = [];
  const query = {
    matches: dark,
    addEventListener: (_: string, l: (e: MediaQueryListEvent) => void) =>
      listeners.push(l),
    removeEventListener: jest.fn(),
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: jest.fn((q: string) =>
      q.includes('prefers-color-scheme')
        ? query
        : { matches: false, addEventListener: jest.fn() },
    ),
  });
  return {
    setSystemDark(value: boolean) {
      listeners.forEach((l) => l({ matches: value } as MediaQueryListEvent));
    },
  };
}

describe('ThemeService', () => {
  function create(): ThemeService {
    const service = TestBed.inject(ThemeService);
    TestBed.tick(); // run the effect that writes <html data-theme>
    return service;
  }

  const htmlTheme = () => document.documentElement.dataset['theme'];

  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
    TestBed.resetTestingModule();
  });

  afterEach(() => {
    // Leave jsdom as we found it for other suites.
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it('follows the OS by default', () => {
    mockMatchMedia(true);
    const service = create();

    expect(service.preference()).toBe('system');
    expect(service.theme()).toBe('dark');
    expect(htmlTheme()).toBe('dark');
  });

  it('reacts when the OS theme changes while on "system"', () => {
    const media = mockMatchMedia(false);
    const service = create();
    expect(service.theme()).toBe('light');

    media.setSystemDark(true);
    TestBed.tick();

    expect(service.theme()).toBe('dark');
    expect(htmlTheme()).toBe('dark');
  });

  it('restores a saved preference', () => {
    mockMatchMedia(true);
    localStorage.setItem(THEME_STORAGE_KEY, 'light');

    const service = create();

    expect(service.preference()).toBe('light');
    expect(htmlTheme()).toBe('light');
  });

  it('ignores an invalid saved value', () => {
    mockMatchMedia(false);
    localStorage.setItem(THEME_STORAGE_KEY, 'neon');

    expect(create().preference()).toBe('system');
  });

  it('setPreference applies the theme and remembers it', () => {
    mockMatchMedia(false);
    const service = create();

    service.setPreference('dark');
    TestBed.tick();

    expect(service.theme()).toBe('dark');
    expect(htmlTheme()).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('an explicit choice wins over the OS setting', () => {
    const media = mockMatchMedia(true);
    const service = create();

    service.setPreference('light');
    media.setSystemDark(true);
    TestBed.tick();

    expect(service.theme()).toBe('light');
  });

  it('works without matchMedia (falls back to light)', () => {
    const service = create();

    expect(service.theme()).toBe('light');
    service.setPreference('dark');
    expect(service.theme()).toBe('dark');
  });
});
