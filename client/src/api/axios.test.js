import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('expired sessions', () => {
  let api;
  let replace;

  beforeEach(async () => {
    vi.resetModules();
    const storage = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    });
    replace = vi.fn();
    vi.stubGlobal('window', { location: { replace } });
    api = (await import('./axios')).default;
    api.defaults.adapter = (config) => Promise.reject({ config, response: { status: 401 } });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('clears the expired session before redirecting once for concurrent failures', async () => {
    localStorage.setItem('token', 'expired');
    localStorage.setItem('user', '{}');
    replace.mockImplementation(() => {
      expect(localStorage.getItem('token')).toBeNull();
      expect(localStorage.getItem('user')).toBeNull();
    });
    await Promise.allSettled([api.get('/notifications'), api.get('/auth/me/saved-posts')]);
    expect(replace).toHaveBeenCalledExactlyOnceWith('/login');
  });

  it('sends an expired counselor session to its login page', async () => {
    localStorage.setItem('counselorToken', 'expired');
    localStorage.setItem('counselor', '{}');
    await api.get('/counselors/me/bookings').catch(() => {});
    expect(localStorage.getItem('counselorToken')).toBeNull();
    expect(localStorage.getItem('counselor')).toBeNull();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/counselor-login');
  });

  it('keeps rejected login attempts on the form', async () => {
    await api.post('/auth/login', {}).catch(() => {});
    expect(replace).not.toHaveBeenCalled();
    await api.post('/counselors/login', {}).catch(() => {});
    expect(replace).not.toHaveBeenCalled();
  });
});
