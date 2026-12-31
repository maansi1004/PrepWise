import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../src/api/axios.js', () => ({ default: api }));

const { default: ResourceBody } = await import('../src/components/ResourceBody.jsx');

const pdf = {
  id: 'r1', categoryId: 'c1', title: 'OS notes', fileName: 'os.pdf', mimeType: 'application/pdf',
  fileUrl: 'https://x/sign/os.pdf?token=old',
};

beforeEach(() => {
  api.get.mockReset();
  vi.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => vi.useRealTimers());

describe('ResourceBody signed file links', () => {
  it('a fresh link is a normal link (no API call, no popup)', async () => {
    const user = userEvent.setup();
    render(<ResourceBody r={pdf} />);
    const link = screen.getByRole('link', { name: 'os.pdf' });
    expect(link).toHaveAttribute('href', pdf.fileUrl);
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    link.addEventListener('click', (e) => e.preventDefault()); // keep jsdom from navigating
    await user.click(link);
    expect(api.get).not.toHaveBeenCalled();
    expect(window.open).not.toHaveBeenCalled();
  });

  it('after ~an hour the click asks the API for a fresh signed URL first', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    api.get.mockResolvedValue({ data: { url: 'https://x/sign/os.pdf?token=NEW', expiresIn: 3600 } });
    render(<ResourceBody r={pdf} />);

    vi.advanceTimersByTime(55 * 60 * 1000);
    await user.click(screen.getByRole('link', { name: 'os.pdf' }));

    expect(api.get).toHaveBeenCalledWith('/categories/c1/resources/r1/file-url');
    await waitFor(() => expect(window.open).toHaveBeenCalledWith('https://x/sign/os.pdf?token=NEW', '_blank', 'noopener,noreferrer'));
  });

  it('falls back to the existing link if refreshing fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    api.get.mockRejectedValue(new Error('offline'));
    render(<ResourceBody r={pdf} />);
    vi.advanceTimersByTime(55 * 60 * 1000);
    await user.click(screen.getByRole('link', { name: 'os.pdf' }));
    await waitFor(() => expect(window.open).toHaveBeenCalledWith(pdf.fileUrl, '_blank', 'noopener,noreferrer'));
  });

  it('shows images from the signed URL', () => {
    render(<ResourceBody r={{ ...pdf, title: 'Diagram', fileName: 'd.png', mimeType: 'image/png', fileUrl: 'https://x/sign/d.png?token=t' }} />);
    expect(screen.getByAltText('Diagram')).toHaveAttribute('src', 'https://x/sign/d.png?token=t');
  });

  it('tells the user when a file exists but its link could not be created', () => {
    render(<ResourceBody r={{ ...pdf, fileUrl: null }} />);
    expect(screen.getByText(/os\.pdf/)).toBeInTheDocument();
    expect(screen.getByText(/link unavailable/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('renders nothing file-related for notes and links', () => {
    render(<ResourceBody r={{ id: 'n', title: 'Note', content: 'Just text', url: 'https://example.com', fileUrl: null, fileName: null }} />);
    expect(screen.getByText('Just text')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'https://example.com' })).toBeInTheDocument();
    expect(screen.queryByText(/link unavailable/)).not.toBeInTheDocument();
  });

  it('renders Markdown headings, checklists, and copyable fenced code blocks safely', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const md = [
      '## Docker Setup',
      '- [x] Install engine',
      '- [ ] Run container',
      '```bash',
      'docker compose up -d',
      '```',
    ].join('\n');

    render(<ResourceBody r={{ id: 'm1', title: 'Docker', content: md }} />);
    expect(screen.getByText('Docker Setup')).toBeInTheDocument();
    expect(screen.getByText('Install engine')).toBeInTheDocument();
    expect(screen.getByText('docker compose up -d')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Copy code snippet' }));
    expect(writeText).toHaveBeenCalledWith('docker compose up -d');
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });
});
