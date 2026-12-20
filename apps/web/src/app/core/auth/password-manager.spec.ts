import { offerToSavePassword } from './password-manager';

describe('offerToSavePassword', () => {
  const scope = globalThis as unknown as Record<string, unknown>;
  let store: jest.Mock;

  beforeEach(() => {
    store = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: { store },
    });
  });

  afterEach(() => {
    delete scope['PasswordCredential'];
  });

  it('hands the credentials to the browser when the API exists', () => {
    const created: unknown[] = [];
    scope['PasswordCredential'] = class {
      constructor(data: unknown) {
        created.push(data);
      }
    };

    offerToSavePassword('ann@example.com', 'secret-password', 'Ann');

    expect(created).toEqual([
      { id: 'ann@example.com', password: 'secret-password', name: 'Ann' },
    ]);
    expect(store).toHaveBeenCalledTimes(1);
  });

  it('does nothing in browsers without PasswordCredential', () => {
    offerToSavePassword('ann@example.com', 'secret-password');

    expect(store).not.toHaveBeenCalled();
  });

  it('never throws, even if the browser refuses', () => {
    scope['PasswordCredential'] = class {
      constructor() {
        throw new TypeError('bad input');
      }
    };

    expect(() => offerToSavePassword('x', 'y')).not.toThrow();
  });
});
