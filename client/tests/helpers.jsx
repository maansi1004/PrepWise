import { render } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { vi } from 'vitest';

// One mutable auth state shared by the mocked AuthContext in every test file.
export const auth = {
  user: { id: 'u1', email: 'maansi@test.dev' },
  loading: false,
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
};

export const resetAuth = () => {
  auth.user = { id: 'u1', email: 'maansi@test.dev' };
  auth.loading = false;
  auth.login = vi.fn();
  auth.register = vi.fn();
  auth.logout = vi.fn();
};

export function renderAt(ui, { path = '/', route = '/' } = {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={route} element={ui} />
        <Route path="*" element={<div data-testid="elsewhere" />} />
      </Routes>
    </MemoryRouter>,
  );
}

export const apiError = (status, message) => Object.assign(new Error(message), { response: { status, data: { error: message } } });
