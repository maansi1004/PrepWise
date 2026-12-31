import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { auth, resetAuth } from './helpers.jsx';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../src/api/axios.js', () => ({ default: api }));
vi.mock('../src/lib/supabase.js', () => ({ supabase: {}, supabaseConfigured: true }));
vi.mock('../src/context/AuthContext.jsx', async () => {
  const h = await import('./helpers.jsx');
  return { useAuth: () => h.auth, AuthProvider: ({ children }) => children };
});

const { default: App } = await import('../src/App.jsx');

beforeEach(() => {
  resetAuth();
  api.get.mockReset().mockResolvedValue({ data: [] });
});

describe('routing and route guards', () => {
  it('sends signed-out visitors to the login page from any protected URL', () => {
    auth.user = null;
    for (const path of ['/dashboard', '/library', '/capture', '/revision', '/prep', '/coding', '/tasks', '/subjects/x', '/categories/y']) {
      window.history.pushState({}, '', path);
      const { unmount } = render(<App />);
      expect(screen.getByText('Welcome back'), path).toBeInTheDocument();
      unmount();
    }
  });

  it('renders protected pages for signed-in users', async () => {
    window.history.pushState({}, '', '/tasks');
    render(<App />);
    expect(await screen.findByText('Plan your prep day by day.')).toBeInTheDocument();
  });

  it('redirects signed-in users away from login/register', async () => {
    for (const path of ['/login', '/register']) {
      window.history.pushState({}, '', path);
      const { unmount } = render(<App />);
      expect(await screen.findByText('Your Subjects')).toBeInTheDocument();
      unmount();
    }
  });

  it('shows a loading state while the session is being restored', () => {
    auth.loading = true;
    window.history.pushState({}, '', '/dashboard');
    render(<App />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByText('Welcome back')).not.toBeInTheDocument();
  });

  it('unknown URLs fall back to the dashboard', async () => {
    window.history.pushState({}, '', '/no/such/page');
    render(<App />);
    expect(await screen.findByText('Your Subjects')).toBeInTheDocument();
  });

  it('the navbar links to revision, interview prep, and tasks', async () => {
    window.history.pushState({}, '', '/dashboard');
    render(<App />);
    expect(await screen.findByRole('link', { name: /All Resources/ })).toHaveAttribute('href', '/library');
    expect(screen.getByRole('link', { name: /Revise/ })).toHaveAttribute('href', '/revision');
    expect(screen.getByRole('link', { name: /Interview Prep/ })).toHaveAttribute('href', '/prep');
    expect(screen.getByRole('link', { name: /Coding/ })).toHaveAttribute('href', '/coding');
    expect(screen.getByRole('link', { name: /Tasks/ })).toHaveAttribute('href', '/tasks');
  });

  it('allows signed-out visitors to open public shared folder links (/share/:token)', async () => {
    auth.user = null;
    api.get.mockResolvedValueOnce({
      data: {
        token: 'abcdefghijkl123456',
        subjectName: 'DevOps',
        categoryName: 'Kubernetes Pack',
        count: 1,
        resources: [{ id: 'r1', title: 'Pod Debugging', topic: 'K8s', content: 'kubectl describe pod' }],
      },
    });
    window.history.pushState({}, '', '/share/abcdefghijkl123456');
    render(<App />);
    expect(await screen.findByText('Kubernetes Pack')).toBeInTheDocument();
    expect(screen.getByText('Pod Debugging')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Sign in to Copy to My PrepAll/ })).toBeInTheDocument();
  });
});
