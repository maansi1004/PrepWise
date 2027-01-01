import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { auth, resetAuth, renderAt, apiError } from './helpers.jsx';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../src/api/axios.js', () => ({ default: api }));
vi.mock('../src/context/AuthContext.jsx', async () => {
  const h = await import('./helpers.jsx');
  return { useAuth: () => h.auth, AuthProvider: ({ children }) => children };
});

const { default: Dashboard } = await import('../src/pages/Dashboard.jsx');
const { default: SubjectPage } = await import('../src/pages/SubjectPage.jsx');
const { default: CategoryPage } = await import('../src/pages/CategoryPage.jsx');
const { default: RevisionPage } = await import('../src/pages/RevisionPage.jsx');
const { default: InterviewPrepPage } = await import('../src/pages/InterviewPrepPage.jsx');
const { default: CodingPage } = await import('../src/pages/CodingPage.jsx');
const { default: LibraryPage } = await import('../src/pages/LibraryPage.jsx');
const { default: CapturePage } = await import('../src/pages/CapturePage.jsx');
const { default: SharedFolderPage } = await import('../src/pages/SharedFolderPage.jsx');
const { default: TasksPage } = await import('../src/pages/TasksPage.jsx');
const { default: Login } = await import('../src/pages/Login.jsx');
const { default: Register } = await import('../src/pages/Register.jsx');
const { resetRevisionStore } = await import('../src/lib/revisionStore.js');
const { resetFocusTimer } = await import('../src/components/FocusTimer.jsx');
const { resetReminderStore } = await import('../src/lib/reminderStore.js');
const { getDailyQuote } = await import('../src/lib/quotes.js');
const { buildMarkdownExport, buildJsonExport } = await import('../src/lib/exportPack.js');
const { buildClipperBookmarklet } = await import('../src/lib/bookmarklet.js');

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  resetAuth();
  resetRevisionStore();
  resetFocusTimer();
  resetReminderStore();
  localStorage.clear();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

// ---------------------------------------------------------------- Dashboard

describe('Dashboard', () => {
  const subjects = [
    { id: 's1', name: 'DSA' },
    { id: 's2', name: 'OS' },
  ];

  it('lists subjects with links to their pages and shows the signed-in user', async () => {
    api.get.mockResolvedValue({ data: subjects });
    renderAt(<Dashboard />, { path: '/dashboard', route: '/dashboard' });

    expect(await screen.findByText('DSA')).toBeInTheDocument();
    expect(screen.getByText('DSA').closest('a')).toHaveAttribute('href', '/subjects/s1');
    expect(screen.getByText('maansi@test.dev')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/subjects');
  });

  it('shows an empty state and a load error', async () => {
    api.get.mockResolvedValueOnce({ data: [] });
    const { unmount } = renderAt(<Dashboard />);
    expect(await screen.findByText(/No subjects yet/)).toBeInTheDocument();
    unmount();

    api.get.mockRejectedValueOnce(apiError(500, 'Internal server error'));
    renderAt(<Dashboard />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Internal server error');
  });

  it('creates a subject', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({ data: { id: 's9', name: 'Networks' } });
    renderAt(<Dashboard />);
    await screen.findByText(/No subjects yet/);

    await user.type(screen.getByLabelText('New subject name'), 'Networks');
    await user.click(screen.getByRole('button', { name: /Add Subject/ }));

    expect(api.post).toHaveBeenCalledWith('/subjects', { name: 'Networks' });
    expect(await screen.findByText('Networks')).toBeInTheDocument();
    expect(screen.getByLabelText('New subject name')).toHaveValue('');
  });

  it('surfaces a duplicate-subject error from the API', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: subjects });
    api.post.mockRejectedValue(apiError(409, 'Subject already exists'));
    renderAt(<Dashboard />);
    await screen.findByText('DSA');

    await user.type(screen.getByLabelText('New subject name'), 'DSA');
    await user.click(screen.getByRole('button', { name: /Add Subject/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Subject already exists');
  });

  it('renames a subject', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: subjects });
    api.patch.mockResolvedValue({ data: { id: 's1', name: 'Algorithms' } });
    renderAt(<Dashboard />);
    await screen.findByText('DSA');

    await user.click(screen.getAllByRole('button', { name: /Rename/ })[0]);
    const input = screen.getByLabelText('Subject name');
    await user.clear(input);
    await user.type(input, 'Algorithms');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(api.patch).toHaveBeenCalledWith('/subjects/s1', { name: 'Algorithms' });
    expect(await screen.findByText('Algorithms')).toBeInTheDocument();
    expect(screen.queryByText('DSA')).not.toBeInTheDocument();
  });

  it('deletes a subject only after confirmation', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: subjects });
    api.delete.mockResolvedValue({});
    renderAt(<Dashboard />);
    await screen.findByText('DSA');

    window.confirm.mockReturnValueOnce(false);
    await user.click(screen.getAllByRole('button', { name: /Delete/ })[0]);
    expect(api.delete).not.toHaveBeenCalled();

    await user.click(screen.getAllByRole('button', { name: /Delete/ })[0]);
    expect(api.delete).toHaveBeenCalledWith('/subjects/s1');
    await waitFor(() => expect(screen.queryByText('DSA')).not.toBeInTheDocument());
  });

  it('keyword search hits /search and shows where each result lives', async () => {
    const user = userEvent.setup();
    api.get.mockImplementation(async (url) =>
      url === '/subjects'
        ? { data: subjects }
        : { data: [{ id: 'r1', title: 'Deadlock notes', topic: 'OS', categoryId: 'c7', category: { name: 'pdf', subject: { name: 'OS' } } }] },
    );
    renderAt(<Dashboard />);
    await screen.findByText('DSA');

    await user.type(screen.getByLabelText('Search all resources'), 'dead lock');
    expect(await screen.findByText('Deadlock notes')).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith('/search?q=dead%20lock');
    expect(screen.getByText('OS → pdf')).toBeInTheDocument();
    expect(screen.getByText('Deadlock notes').closest('a')).toHaveAttribute('href', '/categories/c7');
    expect(screen.getByText('1 result')).toBeInTheDocument();
  });

  it('"By meaning" hits /search/semantic and shows the matching snippet', async () => {
    const user = userEvent.setup();
    api.get.mockImplementation(async (url) =>
      url === '/subjects'
        ? { data: subjects }
        : { data: [{ id: 'r1', title: 'Deadlock', topic: null, categoryId: 'c7', categoryName: 'notes', subjectName: 'OS', matchedChunk: 'Circular wait is one of the four conditions.' }] },
    );
    renderAt(<Dashboard />);
    await screen.findByText('DSA');

    await user.click(screen.getByRole('button', { name: 'By meaning' }));
    await user.type(screen.getByLabelText('Search all resources'), 'cycle of waiting');
    expect(await screen.findByText(/Circular wait is one of/)).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith('/search/semantic?q=cycle%20of%20waiting');
    expect(screen.getByText('OS → notes')).toBeInTheDocument();
  });

  it('shows search failures and clears results when the box is emptied', async () => {
    const user = userEvent.setup();
    api.get.mockImplementation(async (url) => {
      if (url === '/subjects') return { data: subjects };
      throw apiError(503, 'Semantic search is temporarily unavailable');
    });
    renderAt(<Dashboard />);
    await screen.findByText('DSA');

    await user.click(screen.getByRole('button', { name: 'By meaning' }));
    await user.type(screen.getByLabelText('Search all resources'), 'x');
    expect(await screen.findByText('Semantic search is temporarily unavailable')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Search all resources'));
    await waitFor(() => expect(screen.queryByText('Semantic search is temporarily unavailable')).not.toBeInTheDocument());
  });

  it('logs out via the navbar', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [] });
    renderAt(<Dashboard />);
    await user.click(screen.getByRole('button', { name: /Logout/ }));
    expect(auth.logout).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- SubjectPage

describe('SubjectPage', () => {
  const path = '/subjects/s1';
  const route = '/subjects/:subjectId';

  it('lists, creates, renames and deletes categories using subject-scoped URLs', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [{ id: 'c1', name: 'pdf' }] });
    api.post.mockResolvedValue({ data: { id: 'c2', name: 'links' } });
    api.patch.mockResolvedValue({ data: { id: 'c1', name: 'papers' } });
    api.delete.mockResolvedValue({});
    renderAt(<SubjectPage />, { path, route });

    expect(await screen.findByText('pdf')).toHaveAttribute('href', '/categories/c1');
    expect(api.get).toHaveBeenCalledWith('/subjects/s1/categories');

    await user.type(screen.getByLabelText('New category name'), 'links');
    await user.click(screen.getByRole('button', { name: /Add/ }));
    expect(api.post).toHaveBeenCalledWith('/subjects/s1/categories', { name: 'links' });
    expect(await screen.findByText('links')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: /Rename/ })[0]);
    const input = screen.getByLabelText('Category name');
    await user.clear(input);
    await user.type(input, 'papers');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.patch).toHaveBeenCalledWith('/subjects/s1/categories/c1', { name: 'papers' });
    expect(await screen.findByText('papers')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: /Delete/ })[0]);
    expect(api.delete).toHaveBeenCalledWith('/subjects/s1/categories/c1');
    await waitFor(() => expect(screen.queryByText('papers')).not.toBeInTheDocument());
  });

  it('shows the API error when creation fails', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [] });
    api.post.mockRejectedValue(apiError(409, 'Category already exists'));
    renderAt(<SubjectPage />, { path, route });
    await screen.findByText(/No categories yet/);
    await user.type(screen.getByLabelText('New category name'), 'pdf');
    await user.click(screen.getByRole('button', { name: /Add/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Category already exists');
  });
});

// ---------------------------------------------------------------- CategoryPage

describe('CategoryPage', () => {
  const path = '/categories/c1';
  const route = '/categories/:categoryId';
  const note = { id: 'r1', title: 'Two pointers', topic: 'arrays', content: 'Use two indices.', url: null, fileUrl: null, mimeType: null, summary: null, dateRevised: null, nextReviewDate: null };
  const pdf = { id: 'r2', title: 'OS notes', topic: 'Deadlock', content: null, url: null, fileUrl: 'https://x/f.pdf?token=a', fileName: 'f.pdf', mimeType: 'application/pdf', summary: 'About deadlock.', dateRevised: null, nextReviewDate: null };
  const img = { id: 'r3', title: 'Diagram', topic: null, content: null, url: 'https://example.com', fileUrl: 'https://x/d.png?token=b', fileName: 'd.png', mimeType: 'image/png', summary: null, dateRevised: null, nextReviewDate: null };

  it('renders notes, PDFs, images and links with the right controls', async () => {
    api.get.mockResolvedValue({ data: [note, pdf, img] });
    renderAt(<CategoryPage />, { path, route });

    expect(await screen.findByText('Two pointers')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/categories/c1/resources');
    expect(screen.getByText('Use two indices.')).toBeInTheDocument();
    expect(screen.getByText('About deadlock.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'f.pdf' })).toHaveAttribute('href', 'https://x/f.pdf?token=a');
    expect(screen.getByAltText('Diagram')).toHaveAttribute('src', 'https://x/d.png?token=b');
    expect(screen.getByRole('link', { name: 'https://example.com' })).toHaveAttribute('target', '_blank');
    // Summary button exists for all file resources (PDFs, images, docs), and says Re-summarize once a summary exists
    expect(screen.getAllByRole('button', { name: /summar/i })).toHaveLength(2);
    expect(screen.getByRole('button', { name: /Re-summarize/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Get summary/ })).toBeInTheDocument();
  });

  it('filters by title or topic', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [note, pdf] });
    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('Two pointers');

    await user.type(screen.getByLabelText('Filter resources'), 'deadlock');
    expect(screen.queryByText('Two pointers')).not.toBeInTheDocument();
    expect(screen.getByText('OS notes')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Filter resources'));
    await user.type(screen.getByLabelText('Filter resources'), 'zzz');
    expect(screen.getByText('No matches')).toBeInTheDocument();
  });

  it('uploads a file as multipart form data to the category endpoint', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({ data: {} });
    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('No resources yet');

    await user.click(screen.getByRole('button', { name: /Add Resource/ }));
    await user.type(screen.getByLabelText('Title'), 'Lecture 3');
    await user.type(screen.getByLabelText('URL'), 'github.com/x');
    const file = new File(['%PDF-1.4'], 'lecture3.pdf', { type: 'application/pdf' });
    await user.upload(screen.getByLabelText('File'), file);
    expect(screen.getByText('lecture3.pdf')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add Resource' }));

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const [url, body] = api.post.mock.calls[0];
    expect(url).toBe('/categories/c1/resources');
    expect(body).toBeInstanceOf(FormData);
    expect(body.get('title')).toBe('Lecture 3');
    expect(body.get('url')).toBe('github.com/x');
    expect(body.get('file').name).toBe('lecture3.pdf');
    expect(api.get).toHaveBeenCalledTimes(2); // list is re-fetched after saving
    await waitFor(() => expect(screen.queryByLabelText('Title')).not.toBeInTheDocument());
  });

  it('validates the title and shows server errors inside the form', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [] });
    api.post.mockRejectedValue(apiError(413, 'File is too large. Maximum size is 50MB.'));
    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('No resources yet');

    await user.click(screen.getByRole('button', { name: /Add Resource/ }));
    await user.click(screen.getByRole('button', { name: 'Add Resource' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Title is required');
    expect(api.post).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Title'), 'Big');
    await user.click(screen.getByRole('button', { name: 'Add Resource' }));
    expect(await screen.findByText(/Maximum size is 50MB/)).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveValue('Big'); // form kept so nothing is lost
  });

  it('edits a resource via PATCH and hides the file picker while editing', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [note] });
    api.patch.mockResolvedValue({ data: {} });
    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('Two pointers');

    await user.click(screen.getByRole('button', { name: 'More actions for Two pointers' }));
    await user.click(screen.getByRole('menuitem', { name: /Edit/ }));
    expect(screen.getByLabelText('Title')).toHaveValue('Two pointers');
    expect(screen.getByLabelText('Topic')).toHaveValue('arrays');
    expect(screen.queryByLabelText('File')).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText('Title'));
    await user.type(screen.getByLabelText('Title'), 'Sliding window');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    expect(api.patch.mock.calls[0][0]).toBe('/categories/c1/resources/r1');
    expect(api.patch.mock.calls[0][1]).toMatchObject({ title: 'Sliding window', topic: 'arrays' });
  });

  it('deletes after confirmation', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [note] });
    api.delete.mockResolvedValue({});
    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('Two pointers');

    await user.click(screen.getByRole('button', { name: 'More actions for Two pointers' }));
    await user.click(screen.getByRole('menuitem', { name: /Delete/ }));
    expect(api.delete).toHaveBeenCalledWith('/categories/c1/resources/r1');
    await waitFor(() => expect(screen.queryByText('Two pointers')).not.toBeInTheDocument());
  });

  it('rating recall posts to the rate endpoint, closes the panel and updates the review label', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [note] });
    const future = new Date(Date.now() + 3 * 86400000).toISOString();
    api.post.mockResolvedValue({ data: { ...note, dateRevised: new Date().toISOString(), nextReviewDate: future } });
    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('Two pointers');
    expect(screen.getByText('not reviewed yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Again' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Rate recall/ }));
    for (const label of ['Again', 'Hard', 'Good', 'Easy']) expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Good' }));

    expect(api.post).toHaveBeenCalledWith('/categories/c1/resources/r1/rate', { rating: 'good' });
    expect(await screen.findByText('next review in 3 days')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Again' })).not.toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled(); // the old dateRevised PATCH is gone
  });

  it('shows "due now" for overdue items and an error if rating fails', async () => {
    const user = userEvent.setup();
    const overdue = { ...note, dateRevised: '2026-01-01T00:00:00Z', nextReviewDate: '2026-01-02T00:00:00Z' };
    api.get.mockResolvedValue({ data: [overdue] });
    api.post.mockRejectedValue(apiError(500, 'Internal server error'));
    renderAt(<CategoryPage />, { path, route });
    expect(await screen.findByText('due now')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Rate recall/ }));
    await user.click(screen.getByRole('button', { name: 'Easy' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Internal server error');
  });

  it('restricts the file picker to supported types and explains rejected uploads', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [] });
    api.post.mockRejectedValue(apiError(415, 'File type ".exe" is not supported. Allowed: pdf, png.'));
    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('No resources yet');
    await user.click(screen.getByRole('button', { name: /Add Resource/ }));

    const input = screen.getByLabelText('File');
    expect(input.getAttribute('accept')).toContain('.pdf');
    expect(input.getAttribute('accept')).not.toContain('.exe');

    await user.type(screen.getByLabelText('Title'), 'x');
    await user.click(screen.getByRole('button', { name: 'Add Resource' }));
    expect(await screen.findByText(/is not supported/)).toBeInTheDocument();
  });

  it('explains a rate-limit response', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [] });
    api.post.mockRejectedValue(apiError(429, 'Too many requests. Please slow down and try again shortly.'));
    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('No resources yet');
    await user.click(screen.getByRole('button', { name: /Add Resource/ }));
    await user.type(screen.getByLabelText('Title'), 'x');
    await user.click(screen.getByRole('button', { name: 'Add Resource' }));
    expect(await screen.findByText(/Too many requests/)).toBeInTheDocument();
  });

  it('generates a summary for a PDF and shows failures readably', async () => {
    const user = userEvent.setup();
    const bare = { ...pdf, summary: null };
    api.get.mockResolvedValue({ data: [bare] });
    api.post.mockRejectedValueOnce(apiError(422, 'This file has little or no extractable text (likely a scanned or image-based PDF).'));
    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('OS notes');

    await user.click(screen.getByRole('button', { name: 'Get summary' }));
    expect(api.post).toHaveBeenCalledWith('/categories/c1/resources/r2/summarize');
    expect(await screen.findByRole('alert')).toHaveTextContent(/little or no extractable text/);

    api.post.mockRejectedValueOnce(apiError(429, 'Daily AI limit reached. It resets at midnight UTC.'));
    await user.click(screen.getByRole('button', { name: 'Get summary' }));
    expect(await screen.findByText(/Daily AI limit reached/)).toBeInTheDocument();

    api.post.mockResolvedValueOnce({ data: { ...bare, summary: 'Fresh summary.' } });
    await user.click(screen.getByRole('button', { name: 'Get summary' }));
    expect(await screen.findByText('Fresh summary.')).toBeInTheDocument();
  });

  it('distills a resource into atomic Q&A flashcards in the same category', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [note] });
    api.post.mockResolvedValue({
      data: {
        count: 2,
        cards: [
          { ...note, id: 'fc1', title: 'Q: When do two pointers work in O(n)?', content: 'When the array is sorted or monotonic.' },
          { ...note, id: 'fc2', title: 'Q: Space complexity of two pointers?', content: 'O(1) auxiliary space.' },
        ],
      },
    });
    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('Two pointers');

    await user.click(screen.getByRole('button', { name: 'More actions for Two pointers' }));
    await user.click(screen.getByRole('menuitem', { name: /Make flashcards/ }));
    expect(api.post).toHaveBeenCalledWith('/categories/c1/resources/r1/flashcards', { count: 4 });
    expect(await screen.findByText('Q: When do two pointers work in O(n)?')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Created 2 atomic Q&A flashcards/);
  });

  it('offers Get summary and Make flashcards on link-only resource cards', async () => {
    const user = userEvent.setup();
    const linkCard = {
      id: 'r9',
      title: 'CP-Algorithms Dijkstra',
      topic: null,
      content: null,
      url: 'https://cp-algorithms.com/graph/dijkstra.html',
      fileUrl: null,
      fileName: null,
      mimeType: null,
      summary: null,
      dateRevised: null,
      nextReviewDate: null,
    };
    api.get.mockResolvedValue({ data: [linkCard] });
    api.post.mockResolvedValueOnce({
      data: { ...linkCard, topic: 'Shortest Paths', summary: 'Webpage summary of Dijkstra.' },
    });

    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('CP-Algorithms Dijkstra');
    await user.click(screen.getByRole('button', { name: 'More actions for CP-Algorithms Dijkstra' }));
    expect(screen.getByRole('menuitem', { name: /Make flashcards/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Get summary' }));
    expect(api.post).toHaveBeenCalledWith('/categories/c1/resources/r9/summarize');
    expect(await screen.findByText('Webpage summary of Dijkstra.')).toBeInTheDocument();
  });

  it('elevates the active resource card with menu-open above sibling cards and closes on outside click or Escape', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [note, pdf] });
    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('Two pointers');

    const firstMoreBtn = screen.getByRole('button', { name: 'More actions for Two pointers' });
    const firstCard = firstMoreBtn.closest('.resource-card');
    expect(firstCard).not.toHaveClass('menu-open');

    await user.click(firstMoreBtn);
    expect(firstCard).toHaveClass('menu-open');
    expect(screen.getByRole('menu', { name: 'Actions for Two pointers' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(firstCard).not.toHaveClass('menu-open');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await user.click(firstMoreBtn);
    expect(firstCard).toHaveClass('menu-open');
    await user.click(document.body);
    expect(firstCard).not.toHaveClass('menu-open');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('marking a card Hard updates its stamp, folder marked count, and sidebar badge immediately', async () => {
    const user = userEvent.setup();
    const nowIso = new Date().toISOString();
    api.get.mockResolvedValue({ data: [note, pdf] });
    api.post.mockResolvedValueOnce({
      data: { ...note, dateRevised: nowIso, nextReviewDate: nowIso, intervalDays: 0, easeFactor: 2.35 },
    });

    renderAt(<CategoryPage />, { path, route });
    await screen.findByText('Two pointers');
    expect(screen.getByRole('button', { name: /0 marked for review/ })).toBeInTheDocument();

    const firstCard = screen.getByText('Two pointers').closest('.resource-card');
    await user.click(within(firstCard).getByRole('button', { name: /Rate recall/ }));
    await user.click(within(firstCard).getByRole('button', { name: 'Hard' }));

    expect(api.post).toHaveBeenCalledWith('/categories/c1/resources/r1/rate', { rating: 'hard' });
    expect(await screen.findByText('marked for review')).toBeInTheDocument();
    const filterBtn = screen.getByRole('button', { name: /1 marked for review/ });
    expect(filterBtn).toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: /Revise/ })).getByText('1')).toBeInTheDocument();

    // Clicking the filter chip filters the folder to only marked cards
    await user.click(filterBtn);
    expect(screen.getByText('Two pointers')).toBeInTheDocument();
    expect(screen.queryByText('OS notes')).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- RevisionPage

describe('RevisionPage', () => {
  const item = (id, title, categoryId = 'c1') => ({
    id, title, topic: 'graphs', categoryId, content: null, url: null, fileUrl: null, summary: null,
    category: { name: 'notes', subject: { name: 'DSA' } },
  });

  it('shows the due queue with where each item lives', async () => {
    api.get.mockResolvedValue({ data: [item('r1', 'BFS'), item('r2', 'DFS')] });
    renderAt(<RevisionPage />);
    expect(await screen.findByText('BFS')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/revision');
    expect(screen.getByText('2 resources due', { exact: false })).toBeInTheDocument();
    expect(screen.getAllByText('DSA → notes')).toHaveLength(2);
  });

  it('rating posts to the resource\'s REAL category path and removes it from the queue', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [item('r1', 'BFS', 'cat-42'), item('r2', 'DFS', 'cat-43')] });
    api.post.mockResolvedValue({ data: {} });
    renderAt(<RevisionPage />);
    await screen.findByText('BFS');

    const card = screen.getByText('BFS').closest('.resource-card');
    await user.click(within(card).getByRole('button', { name: 'Good' }));

    expect(api.post).toHaveBeenCalledWith('/categories/cat-42/resources/r1/rate', { rating: 'good' });
    await waitFor(() => expect(screen.queryByText('BFS')).not.toBeInTheDocument());
    expect(screen.getByText('DFS')).toBeInTheDocument();
  });

  it('offers all four ratings and sends each one correctly', async () => {
    const user = userEvent.setup();
    for (const [label, rating] of [['Again', 'again'], ['Hard', 'hard'], ['Good', 'good'], ['Easy', 'easy']]) {
      api.post.mockReset();
      api.get.mockResolvedValue({ data: [item('r1', 'BFS')] });
      api.post.mockResolvedValue({ data: {} });
      const { unmount } = renderAt(<RevisionPage />);
      await screen.findByText('BFS');
      await user.click(screen.getByRole('button', { name: label }));
      expect(api.post).toHaveBeenCalledWith('/categories/c1/resources/r1/rate', { rating });
      unmount();
    }
  });

  it('keeps the item and shows an error if rating fails', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [item('r1', 'BFS')] });
    api.post.mockRejectedValue(apiError(500, 'Internal server error'));
    renderAt(<RevisionPage />);
    await screen.findByText('BFS');
    await user.click(screen.getByRole('button', { name: 'Easy' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Internal server error');
    expect(screen.getByText('BFS')).toBeInTheDocument();
  });

  it('celebrates an empty queue', async () => {
    api.get.mockResolvedValue({ data: [] });
    renderAt(<RevisionPage />);
    expect(await screen.findByText('All caught up')).toBeInTheDocument();
  });

  it('increments the marked-for-review count immediately when a card is rated Hard', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [item('r1', 'BFS'), item('r2', 'DFS')] });
    const nowIso = new Date().toISOString();
    api.post.mockResolvedValue({
      data: { ...item('r1', 'BFS'), dateRevised: nowIso, nextReviewDate: nowIso, intervalDays: 0 },
    });

    renderAt(<RevisionPage />);
    await screen.findByText('BFS');
    expect(screen.getByText('0 marked for review')).toBeInTheDocument();

    const first = screen.getByText('BFS').closest('.resource-card');
    await user.click(within(first).getByRole('button', { name: 'Hard' }));

    expect(await screen.findByText('1 marked for review')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View in To-Do list/ })).toHaveAttribute('href', '/tasks');
  });
});

// ---------------------------------------------------------------- TasksPage

describe('TasksPage', () => {
  const tasks = [
    { id: 't1', title: 'Revise graphs', date: '2026-03-04T00:00:00.000Z', completed: false },
    { id: 't2', title: 'Mock interview', date: '2026-03-04T00:00:00.000Z', completed: true },
    { id: 't3', title: 'DP practice', date: '2026-03-05T00:00:00.000Z', completed: false },
  ];

  it('groups tasks by day and shows progress', async () => {
    api.get.mockResolvedValue({ data: tasks });
    renderAt(<TasksPage />);
    expect(await screen.findByText('Revise graphs')).toBeInTheDocument();
    expect(screen.getByText('1 of 3 done')).toBeInTheDocument();
    expect(document.querySelectorAll('.day-heading')).toHaveLength(2);
    expect(screen.getByLabelText('Mark "Mock interview" done')).toBeChecked();
    expect(screen.getByText('Mock interview')).toHaveClass('done');
  });

  it('adds a task for the chosen date', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({ data: { id: 't9', title: 'System design', date: '2026-04-01T00:00:00.000Z', completed: false } });
    renderAt(<TasksPage />);
    await screen.findByText(/No tasks yet/);

    await user.type(screen.getByLabelText('Task title'), 'System design');
    const date = screen.getByLabelText('Task date');
    await user.clear(date);
    await user.type(date, '2026-04-01');
    await user.click(screen.getByRole('button', { name: /Add Task/ }));

    expect(api.post).toHaveBeenCalledWith('/tasks', { title: 'System design', date: '2026-04-01' });
    expect(await screen.findByText('System design')).toBeInTheDocument();
    expect(screen.getByLabelText('Task title')).toHaveValue('');
  });

  it('toggles and deletes', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: tasks });
    api.patch.mockResolvedValue({ data: { ...tasks[0], completed: true } });
    api.delete.mockResolvedValue({});
    renderAt(<TasksPage />);
    await screen.findByText('Revise graphs');

    await user.click(screen.getByLabelText('Mark "Revise graphs" done'));
    expect(api.patch).toHaveBeenCalledWith('/tasks/t1/toggle');
    await waitFor(() => expect(screen.getByLabelText('Mark "Revise graphs" done')).toBeChecked());

    await user.click(screen.getByLabelText('Delete "DP practice"'));
    expect(api.delete).toHaveBeenCalledWith('/tasks/t3');
    await waitFor(() => expect(screen.queryByText('DP practice')).not.toBeInTheDocument());
  });

  it('reports API errors', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [] });
    api.post.mockRejectedValue(apiError(400, 'A valid date is required'));
    renderAt(<TasksPage />);
    await screen.findByText(/No tasks yet/);
    await user.type(screen.getByLabelText('Task title'), 'x');
    await user.click(screen.getByRole('button', { name: /Add Task/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A valid date is required');
  });

  it('renders a separate Marked for Revision section and checks off revised cards', async () => {
    const user = userEvent.setup();
    const pastIso = new Date(Date.now() - 60000).toISOString();
    const futureIso = new Date(Date.now() + 86400000).toISOString();
    api.get.mockImplementation(async (url) => {
      if (url === '/tasks') return { data: tasks };
      if (url === '/revision') {
        return {
          data: [
            {
              id: 'r-hard',
              title: 'Bellman-Ford negative cycles',
              topic: 'Graphs',
              categoryId: 'cat-7',
              dateRevised: pastIso,
              nextReviewDate: pastIso,
              intervalDays: 0,
              category: { name: 'Shortest Paths', subject: { name: 'DSA' } },
            },
            {
              id: 'r-new',
              title: 'Untouched brand new note',
              topic: null,
              categoryId: 'cat-7',
              dateRevised: null,
              nextReviewDate: null,
              intervalDays: 0,
              category: { name: 'Shortest Paths', subject: { name: 'DSA' } },
            },
          ],
        };
      }
      return { data: [] };
    });
    api.post.mockResolvedValue({
      data: { id: 'r-hard', categoryId: 'cat-7', dateRevised: pastIso, nextReviewDate: futureIso, intervalDays: 1 },
    });

    renderAt(<TasksPage />);
    const revSection = await screen.findByRole('region', { name: 'Marked for Revision' });
    expect(within(revSection).getByText('Bellman-Ford negative cycles')).toBeInTheDocument();
    expect(within(revSection).getByText('DSA → Shortest Paths')).toBeInTheDocument();
    expect(within(revSection).getByText('marked for review')).toBeInTheDocument();
    // Untouched brand-new cards are NOT dumped into the Marked for Revision section
    expect(screen.queryByText('Untouched brand new note')).not.toBeInTheDocument();

    await user.click(within(revSection).getByLabelText('Mark "Bellman-Ford negative cycles" revised'));
    expect(api.post).toHaveBeenCalledWith('/categories/cat-7/resources/r-hard/rate', { rating: 'good' });
    await waitFor(() =>
      expect(screen.queryByText('Bellman-Ford negative cycles')).not.toBeInTheDocument(),
    );
  });

  it('manages weekly goals and navigates weeks in the Weekly Planner section', async () => {
    const user = userEvent.setup();
    api.get.mockImplementation(async (url) => {
      if (url === '/tasks') return { data: tasks };
      if (url.startsWith('/tasks/weekly-goals')) {
        return {
          data: [
            { id: 'wg-1', title: 'Organize cloud architecture bookmarks', weekStart: '2026-12-28', completed: false },
          ],
        };
      }
      return { data: [] };
    });

    renderAt(<TasksPage />);
    await user.click(await screen.findByRole('tab', { name: /Weekly Goals/ }));
    const weeklySection = await screen.findByRole('region', { name: 'Weekly Planner' });
    expect(await within(weeklySection).findByText('Organize cloud architecture bookmarks')).toBeInTheDocument();
    expect(within(weeklySection).getByText(/0 \/ 1 weekly goal achieved/)).toBeInTheDocument();

    // Add a new weekly goal
    api.post.mockResolvedValueOnce({
      data: { id: 'wg-2', title: 'Ship side-project MVP', weekStart: '2026-12-28', completed: false },
    });
    await user.type(within(weeklySection).getByLabelText('Weekly goal'), 'Ship side-project MVP');
    await user.click(within(weeklySection).getByRole('button', { name: /Add Goal/ }));
    expect(api.post).toHaveBeenCalledWith(
      '/tasks/weekly-goals',
      expect.objectContaining({ title: 'Ship side-project MVP' }),
    );
    expect(await within(weeklySection).findByText('Ship side-project MVP')).toBeInTheDocument();

    // Toggle weekly goal done
    api.patch.mockResolvedValueOnce({
      data: { id: 'wg-1', title: 'Organize cloud architecture bookmarks', weekStart: '2026-12-28', completed: true },
    });
    await user.click(
      within(weeklySection).getByLabelText('Mark weekly goal "Organize cloud architecture bookmarks" done'),
    );
    expect(api.patch).toHaveBeenCalledWith('/tasks/weekly-goals/wg-1/toggle');
    expect(await within(weeklySection).findByText(/1 \/ 2 weekly goals achieved/)).toBeInTheDocument();

    // Edit weekly goal inline
    api.patch.mockResolvedValueOnce({
      data: { id: 'wg-2', title: 'Ship polished MVP', weekStart: '2026-12-28', completed: false },
    });
    await user.click(within(weeklySection).getByLabelText('Edit weekly goal "Ship side-project MVP"'));
    const editInput = within(weeklySection).getByLabelText('Edit weekly goal');
    await user.clear(editInput);
    await user.type(editInput, 'Ship polished MVP');
    await user.click(within(weeklySection).getByRole('button', { name: 'Save' }));
    expect(api.patch).toHaveBeenCalledWith('/tasks/weekly-goals/wg-2', { title: 'Ship polished MVP' });
    expect(await within(weeklySection).findByText('Ship polished MVP')).toBeInTheDocument();

    // Delete weekly goal
    api.delete.mockResolvedValueOnce({});
    await user.click(within(weeklySection).getByLabelText('Delete weekly goal "Ship polished MVP"'));
    expect(api.delete).toHaveBeenCalledWith('/tasks/weekly-goals/wg-2');
    await waitFor(() =>
      expect(within(weeklySection).queryByText('Ship polished MVP')).not.toBeInTheDocument(),
    );

    // Navigate to next week
    await user.click(within(weeklySection).getByRole('button', { name: 'Next week' }));
    expect(within(weeklySection).getByRole('button', { name: 'This Week' })).toBeInTheDocument();
  });

  it('schedules a timed reminder and pops the live Reminder Alert dialog when its set time arrives', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [] });

    // Schedule a reminder due 180ms from now so we can verify real wakeup popup + snooze + done
    const soonIso = new Date(Date.now() + 180).toISOString();
    api.post.mockResolvedValueOnce({
      data: {
        id: 'rem-1',
        title: 'Submit backend assignment',
        remindAt: soonIso,
        completed: false,
      },
    });

    renderAt(<TasksPage />);
    await user.click(await screen.findByRole('tab', { name: /Reminders/ }));
    const remSection = await screen.findByRole('region', { name: 'Timed Reminders' });
    await user.click(within(remSection).getByRole('button', { name: '+3 hrs' }));
    await user.type(within(remSection).getByLabelText('Reminder text'), 'Submit backend assignment');
    await user.click(within(remSection).getByRole('button', { name: /Set Reminder/ }));

    expect(api.post).toHaveBeenCalledWith(
      '/reminders',
      expect.objectContaining({ title: 'Submit backend assignment' }),
    );
    expect(await within(remSection).findByText('Submit backend assignment')).toBeInTheDocument();

    // Wait for the scheduled time (180ms) to arrive -> global Reminder Alert pops automatically!
    const popup = await screen.findByRole('alertdialog', { name: 'Reminder Alert' }, { timeout: 3000 });
    expect(within(popup).getByText('Reminder Due Now')).toBeInTheDocument();
    expect(within(popup).getByText('Submit backend assignment')).toBeInTheDocument();

    // Snooze +1h -> popup closes immediately until the new time
    const snoozedIso = new Date(Date.now() + 3600000).toISOString();
    api.patch.mockResolvedValueOnce({
      data: { id: 'rem-1', title: 'Submit backend assignment', remindAt: snoozedIso, completed: false },
    });
    await user.click(within(popup).getByRole('button', { name: 'Snooze +1h' }));
    expect(api.patch).toHaveBeenCalledWith('/reminders/rem-1/snooze', { minutes: 60 });
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog', { name: 'Reminder Alert' })).not.toBeInTheDocument(),
    );
  });
});

// ---------------------------------------------------------------- Login / Register

describe('Login', () => {
  it('logs in and goes to the dashboard', async () => {
    const user = userEvent.setup();
    auth.login.mockResolvedValue();
    renderAt(<Login />, { path: '/login', route: '/login' });

    await user.type(screen.getByLabelText('Email'), '  maansi@test.dev ');
    await user.type(screen.getByLabelText('Password'), 'secret1');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(auth.login).toHaveBeenCalledWith('maansi@test.dev', 'secret1');
    expect(await screen.findByTestId('elsewhere')).toBeInTheDocument(); // navigated to /dashboard
  });

  it('shows the error and stays on the page when login fails', async () => {
    const user = userEvent.setup();
    auth.login.mockRejectedValue(new Error('Invalid login credentials'));
    renderAt(<Login />, { path: '/login', route: '/login' });
    await user.type(screen.getByLabelText('Email'), 'a@b.co');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid login credentials');
    expect(screen.queryByTestId('elsewhere')).not.toBeInTheDocument();
  });
});

describe('Register', () => {
  it('enforces a minimum password length client-side', async () => {
    const user = userEvent.setup();
    renderAt(<Register />, { path: '/register', route: '/register' });
    await user.type(screen.getByLabelText('Email'), 'a@b.co');
    await user.type(screen.getByLabelText('Password'), '123');
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.getByRole('alert')).toHaveTextContent('at least 6 characters');
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('tells the user to confirm their email when the project requires it', async () => {
    const user = userEvent.setup();
    auth.register.mockResolvedValue({ needsConfirmation: true });
    renderAt(<Register />, { path: '/register', route: '/register' });
    await user.type(screen.getByLabelText('Email'), 'a@b.co');
    await user.type(screen.getByLabelText('Password'), 'secret1');
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Check your email/);
  });

  it('goes straight to the dashboard when confirmation is off', async () => {
    const user = userEvent.setup();
    auth.register.mockResolvedValue({ needsConfirmation: false });
    renderAt(<Register />, { path: '/register', route: '/register' });
    await user.type(screen.getByLabelText('Email'), 'a@b.co');
    await user.type(screen.getByLabelText('Password'), 'secret1');
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByTestId('elsewhere')).toBeInTheDocument();
  });

  it('shows Supabase errors such as an existing account', async () => {
    const user = userEvent.setup();
    auth.register.mockRejectedValue(new Error('User already registered'));
    renderAt(<Register />, { path: '/register', route: '/register' });
    await user.type(screen.getByLabelText('Email'), 'a@b.co');
    await user.type(screen.getByLabelText('Password'), 'secret1');
    await user.click(screen.getByRole('button', { name: 'Register' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('User already registered');
  });
});

// ---------------------------------------------------------------- InterviewPrepPage

describe('InterviewPrepPage', () => {
  beforeEach(() => {
    api.get.mockImplementation(async (url) => {
      if (url === '/ai/usage') return { data: { used: 4, limit: 200, day: '2026-12-30' } };
      if (url === '/subjects') return { data: [{ id: 's1', name: 'DSA' }] };
      if (url === '/subjects/s1/categories') return { data: [{ id: 'c1', name: 'Graphs' }] };
      return { data: [] };
    });
  });

  it('answers notebook questions with grounded citations and follow-up prompts', async () => {
    const user = userEvent.setup();
    api.post.mockResolvedValue({
      data: {
        answer: 'Dijkstra fails on negative edges because popped nodes cannot be relaxed again [1].',
        sources: [
          {
            id: 'r1',
            title: "Dijkstra's Algorithm",
            topic: 'Shortest Paths',
            categoryId: 'c1',
            categoryName: 'Graphs',
            subjectName: 'DSA',
            snippet: 'Greedy min-heap shortest path...',
          },
        ],
        followUps: ['When should I use Bellman-Ford?'],
      },
    });

    renderAt(<InterviewPrepPage />, { path: '/prep', route: '/prep' });
    expect(await screen.findByText(/4 \/ 200 AI calls today/)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Ask your notebook'), 'Why does Dijkstra fail on negative edges?');
    await user.click(screen.getByRole('button', { name: /Ask Notebook/ }));

    expect(api.post).toHaveBeenCalledWith('/ai/chat', {
      question: 'Why does Dijkstra fail on negative edges?',
      history: [],
    });
    expect(await screen.findByText(/Dijkstra fails on negative edges/)).toBeInTheDocument();
    expect(screen.getByText("Dijkstra's Algorithm").closest('a')).toHaveAttribute('href', '/categories/c1');
    expect(screen.getByRole('button', { name: /When should I use Bellman-Ford\?/ })).toBeInTheDocument();
  });

  it('generates a mock interview quiz, reveals hints, and evaluates candidate answers', async () => {
    const user = userEvent.setup();
    api.post.mockImplementation(async (url) => {
      if (url === '/ai/quiz') {
        return {
          data: {
            questions: [
              {
                id: 'q1',
                question: 'Explain why Dijkstra fails with negative edge weights.',
                topic: 'Graphs',
                hint: 'Think about popped heap vertices.',
                keyPoints: ['Greedy invariant'],
                sourceTitle: 'Graph Notes',
                categoryId: 'c1',
              },
            ],
          },
        };
      }
      return {
        data: {
          score: 9,
          verdict: 'Strong',
          strengths: ['Nailed the greedy finalized-distance invariant'],
          gaps: ['Mention Bellman-Ford O(VE) fallback'],
          idealAnswer: 'Once popped from the priority queue, a vertex distance is assumed minimal.',
        },
      };
    });

    renderAt(<InterviewPrepPage />, { path: '/prep?mode=quiz&subjectId=s1', route: '/prep' });
    await user.click(screen.getByRole('button', { name: /Generate Quiz/ }));

    expect(api.post).toHaveBeenCalledWith('/ai/quiz', { count: 4, difficulty: 'mixed', subjectId: 's1' });
    expect(await screen.findByText('Explain why Dijkstra fails with negative edge weights.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Show hint/ }));
    expect(screen.getByText('Think about popped heap vertices.')).toBeInTheDocument();

    await user.type(
      screen.getByLabelText('Your answer for question 1'),
      'Popped vertices assume no negative edge can reduce an already settled path.',
    );
    await user.click(screen.getByRole('button', { name: /Evaluate Answer/ }));

    expect(api.post).toHaveBeenCalledWith('/ai/quiz/evaluate', {
      question: 'Explain why Dijkstra fails with negative edge weights.',
      answer: 'Popped vertices assume no negative edge can reduce an already settled path.',
      keyPoints: ['Greedy invariant'],
      topic: 'Graphs',
    });
    expect(await screen.findByText('Strong · 9/10')).toBeInTheDocument();
    expect(screen.getByText('Nailed the greedy finalized-distance invariant')).toBeInTheDocument();
    expect(screen.getByText('Mention Bellman-Ford O(VE) fallback')).toBeInTheDocument();
  });

  it('restores the question and provides a 1-click Retry button if RAG chat fails', async () => {
    const user = userEvent.setup();
    api.post
      .mockRejectedValueOnce(apiError(503, 'The AI service is unavailable right now. Please try again later.'))
      .mockResolvedValueOnce({
        data: { answer: 'Recovered answer on retry!', sources: [], followUps: [] },
      });

    renderAt(<InterviewPrepPage />, { path: '/prep', route: '/prep' });
    await user.type(screen.getByLabelText('Ask your notebook'), 'What edge cases exist?');
    await user.click(screen.getByRole('button', { name: /Ask Notebook/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/unavailable right now/);
    expect(screen.getByLabelText('Ask your notebook')).toHaveValue('What edge cases exist?');

    await user.click(screen.getByRole('button', { name: /Retry/ }));
    expect(await screen.findByText('Recovered answer on retry!')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- Daily Quote & CodingPage

describe('Daily motivational Desk Note quote', () => {
  it('rotates deterministically each calendar day and renders inside the sidebar Desk Note', async () => {
    const dayA = getDailyQuote(new Date(2026, 11, 31, 9, 0));
    const dayASameDay = getDailyQuote(new Date(2026, 11, 31, 22, 30));
    const dayB = getDailyQuote(new Date(2027, 0, 1, 8, 0));

    expect(dayA).toEqual(dayASameDay);
    expect(dayA.text).not.toBe(dayB.text);

    api.get.mockResolvedValue({ data: [] });
    renderAt(<Dashboard />, { path: '/dashboard', route: '/dashboard' });
    const todayQuote = getDailyQuote();
    const deskNote = await screen.findByLabelText('Daily motivational quote');
    expect(within(deskNote).getByText(new RegExp(todayQuote.author))).toBeInTheDocument();
  });
});

describe('CodingPage', () => {
  it('logs a LeetCode question with notes, displays its 3-day review status, and reschedules or masters it', async () => {
    const user = userEvent.setup();
    const dueProblem = {
      id: 'cp-1',
      title: 'LC 207 · Course Schedule',
      difficulty: 'medium',
      pattern: 'BFS / DFS',
      platformUrl: 'https://leetcode.com/problems/course-schedule/',
      notes: 'Detect cycle via indegree Kahn topological sort.',
      status: 'scheduled',
      reviewCount: 0,
      nextReviewDate: new Date(Date.now() - 3600000).toISOString(),
    };
    const newThreeDays = new Date(Date.now() + 3 * 86400000).toISOString();

    api.get.mockImplementation(async (url) => {
      if (url === '/coding/problems') return { data: [dueProblem] };
      if (url === '/coding/projects') return { data: [] };
      return { data: [] };
    });

    renderAt(<CodingPage />, { path: '/coding', route: '/coding' });
    expect(await screen.findByText('LC 207 · Course Schedule')).toBeInTheDocument();
    expect(screen.getByText('due for 3-day review')).toBeInTheDocument();

    // Log a brand-new problem
    api.post.mockResolvedValueOnce({
      data: {
        id: 'cp-2',
        title: 'LC 146 · LRU Cache',
        difficulty: 'hard',
        pattern: 'Hash Map',
        platformUrl: 'https://leetcode.com/problems/lru-cache/',
        notes: 'HashMap + doubly linked list.',
        status: 'scheduled',
        reviewCount: 0,
        nextReviewDate: newThreeDays,
      },
    });

    await user.click(screen.getByRole('button', { name: /Log Question/ }));
    await user.type(screen.getByLabelText('Question title'), 'LC 146 · LRU Cache');
    await user.selectOptions(screen.getByLabelText('Difficulty'), 'hard');
    await user.type(screen.getByLabelText('Pattern'), 'Hash Map');
    await user.type(screen.getByLabelText('Question URL'), 'https://leetcode.com/problems/lru-cache/');
    await user.type(screen.getByLabelText('Question notes'), 'HashMap + doubly linked list.');
    await user.click(screen.getByRole('button', { name: /Save & Schedule 3-Day Review/ }));

    expect(api.post).toHaveBeenCalledWith('/coding/problems', {
      title: 'LC 146 · LRU Cache',
      difficulty: 'hard',
      pattern: 'Hash Map',
      platformUrl: 'https://leetcode.com/problems/lru-cache/',
      notes: 'HashMap + doubly linked list.',
    });
    expect(await screen.findByText('LC 146 · LRU Cache')).toBeInTheDocument();
    expect(screen.getByText('3-day review in 3 days')).toBeInTheDocument();

    // Review due problem -> +3 days
    api.post.mockResolvedValueOnce({
      data: { ...dueProblem, reviewCount: 1, nextReviewDate: newThreeDays },
    });
    const dueCard = screen.getByText('LC 207 · Course Schedule').closest('.resource-card');
    await user.click(within(dueCard).getByRole('button', { name: /Review again in 3d/ }));
    expect(api.post).toHaveBeenCalledWith('/coding/problems/cp-1/review', { action: 'again' });
    expect(await screen.findByText('Reviewed 1×')).toBeInTheDocument();
  });

  it('switches to Project Ideas Space, creates a project with resources, and attaches a new resource', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [] });

    renderAt(<CodingPage />, { path: '/coding', route: '/coding' });
    await screen.findByText(/No coding questions logged yet/);

    await user.click(screen.getByRole('tab', { name: /Project Ideas/ }));
    expect(await screen.findByText(/No project ideas saved yet/)).toBeInTheDocument();

    const savedProject = {
      id: 'proj-1',
      title: 'Distributed Rate Limiter',
      status: 'planning',
      techStack: ['Go', 'Redis', 'Docker'],
      description: 'Sliding-window rate limiter middleware.',
      resources: [
        { id: 'res-1', title: 'Redis Lua Guide', url: 'https://redis.io/docs', note: 'Atomic counters' },
      ],
    };
    api.post.mockResolvedValueOnce({ data: savedProject });

    await user.click(screen.getByRole('button', { name: /New Project Idea/ }));
    await user.type(screen.getByLabelText('Project title'), 'Distributed Rate Limiter');
    await user.selectOptions(screen.getByLabelText('Project stage'), 'planning');
    await user.type(screen.getByLabelText('Tech stack'), 'Go, Redis, Docker');
    await user.type(screen.getByLabelText('Project description'), 'Sliding-window rate limiter middleware.');
    await user.type(screen.getByLabelText('Draft resource title'), 'Redis Lua Guide');
    await user.type(screen.getByLabelText('Draft resource URL'), 'https://redis.io/docs');
    await user.type(screen.getByLabelText('Draft resource note'), 'Atomic counters');
    await user.click(screen.getByRole('button', { name: /Add Link/ }));
    await user.click(screen.getByRole('button', { name: /Save Project Idea/ }));

    expect(api.post).toHaveBeenCalledWith(
      '/coding/projects',
      expect.objectContaining({
        title: 'Distributed Rate Limiter',
        status: 'planning',
        techStack: 'Go, Redis, Docker',
      }),
    );
    expect(await screen.findByText('Distributed Rate Limiter')).toBeInTheDocument();
    expect(screen.getByText('Redis Lua Guide')).toBeInTheDocument();

    // Quick-add a second resource straight on the project card
    api.patch.mockResolvedValueOnce({
      data: {
        ...savedProject,
        resources: [
          ...savedProject.resources,
          { id: 'res-2', title: 'System Design RFC', url: 'https://example.com/rfc', note: '' },
        ],
      },
    });
    await user.click(screen.getByRole('button', { name: /Add Resource/ }));
    await user.type(screen.getByLabelText('New resource title for Distributed Rate Limiter'), 'System Design RFC');
    await user.type(screen.getByLabelText('New resource URL for Distributed Rate Limiter'), 'https://example.com/rfc');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(api.patch).toHaveBeenCalledWith(
      '/coding/projects/proj-1',
      expect.objectContaining({
        resources: expect.arrayContaining([
          expect.objectContaining({ title: 'System Design RFC' }),
        ]),
      }),
    );
    expect(await screen.findByText('System Design RFC')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- Universal Resource Manager (Quick Capture, Scratchpad, Pins, Move, Batch Links & Library)

describe('Universal Resource Manager features', () => {
  it('opens Quick Capture from sidebar, drops an unsorted note into Quick Inbox, and autosaves Scratchpad', async () => {
    localStorage.clear();
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValueOnce({
      data: {
        id: 'cap-1',
        title: 'kubectl pod logs',
        content: 'kubectl logs -f pod/api',
        categoryId: 'inbox-c1',
        category: { id: 'inbox-c1', name: 'Unsorted', subject: { id: 'inbox-s1', name: 'Quick Inbox' } },
      },
    });

    renderAt(<Dashboard />, { path: '/dashboard', route: '/dashboard' });
    await user.click(screen.getByRole('button', { name: /Quick Capture/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Quick Capture' });

    await user.type(within(dialog).getByLabelText('Capture note'), 'kubectl logs -f pod/api');
    await user.click(within(dialog).getByRole('button', { name: /Save to Desk/ }));

    expect(api.post).toHaveBeenCalledWith('/inbox/capture', { content: 'kubectl logs -f pod/api' });
    expect(await within(dialog).findByRole('status')).toHaveTextContent(/Quick Inbox/);
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));

    // Open Desk Scratchpad, autosave locally, and promote to Quick Inbox
    api.post.mockResolvedValueOnce({
      data: { id: 'cap-2', title: 'Brainstorm auth flow', categoryId: 'inbox-c1' },
    });
    await user.click(screen.getByRole('button', { name: /Scratchpad/ }));
    const pad = await screen.findByLabelText('Scratchpad notes');
    await user.type(pad, 'Brainstorm auth flow');
    expect(localStorage.getItem('prepall_scratchpad_u1') || localStorage.getItem('prepall_scratchpad_maansi@test.dev')).toContain(
      'Brainstorm auth flow',
    );
    await user.click(screen.getByRole('button', { name: /Save to Quick Inbox/ }));
    expect(api.post).toHaveBeenCalledWith('/inbox/capture', { content: 'Brainstorm auth flow' });
  });

  it('pins cards, moves cards between folders, and batch-imports URLs in CategoryPage', async () => {
    const user = userEvent.setup();
    const card = {
      id: 'r1',
      title: 'Postgres Indexing Guide',
      topic: 'SQL',
      content: 'Use GIN for JSONB.',
      url: null,
      fileUrl: null,
      pinned: false,
      dateRevised: null,
      nextReviewDate: null,
    };
    api.get.mockImplementation(async (url) => {
      if (url === '/categories/c1/resources') return { data: [card] };
      if (url === '/subjects') return { data: [{ id: 's1', name: 'Backend' }] };
      if (url === '/subjects/s1/categories') return { data: [{ id: 'c1', name: 'Inbox' }, { id: 'c2', name: 'Postgres' }] };
      return { data: [] };
    });

    renderAt(<CategoryPage />, { path: '/categories/c1', route: '/categories/:categoryId' });
    await screen.findByText('Postgres Indexing Guide');

    // Pin card
    api.post.mockResolvedValueOnce({ data: { id: 'r1', pinned: true } });
    await user.click(screen.getByRole('button', { name: 'Pin Postgres Indexing Guide' }));
    expect(api.post).toHaveBeenCalledWith('/resources/r1/pin', { pinned: true });
    expect(await screen.findByText('Pinned')).toBeInTheDocument();

    // Batch import tab URLs (tucked inside Folder tools menu)
    api.post.mockResolvedValueOnce({
      data: {
        count: 2,
        resources: [
          { id: 'b1', title: 'MDN Fetch', topic: 'Web', url: 'https://developer.mozilla.org/fetch', pinned: false },
          { id: 'b2', title: 'Node Streams', topic: 'Node', url: 'https://nodejs.org/streams', pinned: false },
        ],
      },
    });
    await user.click(screen.getByRole('button', { name: 'Folder tools' }));
    await user.click(screen.getByRole('menuitem', { name: /Batch Import Links/ }));
    await user.type(
      screen.getByLabelText('Batch URLs'),
      'https://developer.mozilla.org/fetch\nhttps://nodejs.org/streams',
    );
    await user.click(screen.getByRole('button', { name: 'Import All Links' }));
    expect(api.post).toHaveBeenCalledWith('/categories/c1/resources/batch-links', {
      rawUrls: 'https://developer.mozilla.org/fetch\nhttps://nodejs.org/streams',
    });
    expect(await screen.findByText('MDN Fetch')).toBeInTheDocument();

    // Move card to another folder (tucked inside card More menu)
    api.post.mockResolvedValueOnce({
      data: { ...card, categoryId: 'c2', category: { id: 'c2', name: 'Postgres', subject: { name: 'Backend' } } },
    });
    const pgCard = screen.getByText('Postgres Indexing Guide').closest('.resource-card');
    await user.click(within(pgCard).getByRole('button', { name: 'More actions for Postgres Indexing Guide' }));
    await user.click(within(pgCard).getByRole('menuitem', { name: /Move to folder/ }));
    await screen.findByRole('option', { name: 'Postgres' });
    await user.click(within(pgCard).getByRole('button', { name: 'Move Card' }));
    expect(api.post).toHaveBeenCalledWith('/resources/r1/move', { targetCategoryId: 'c2' });
    await waitFor(() => expect(screen.queryByText('Postgres Indexing Guide')).not.toBeInTheDocument());
  });

  it('filters across All Resources in LibraryPage by media type and topic tag, and formats exports', async () => {
    const user = userEvent.setup();
    const items = [
      {
        id: 'l1',
        title: 'Cloudflare Workers Docs',
        topic: 'Edge',
        url: 'https://developers.cloudflare.com/workers/',
        pinned: true,
        categoryId: 'c1',
        category: { name: 'Cloud', subject: { name: 'Infra' } },
      },
      {
        id: 'n1',
        title: 'SSH Tunnel Command',
        topic: 'Linux',
        content: '`ssh -L 5432:localhost:5432 prod`',
        url: null,
        pinned: false,
        categoryId: 'c2',
        category: { name: 'CLI', subject: { name: 'Snippets' } },
      },
    ];
    api.get.mockResolvedValue({ data: items });

    renderAt(<LibraryPage />, { path: '/library', route: '/library' });
    expect(await screen.findByText('Cloudflare Workers Docs')).toBeInTheDocument();
    expect(screen.getByText('SSH Tunnel Command')).toBeInTheDocument();

    // Filter to Links only
    await user.click(screen.getByRole('button', { name: /^Links \(1\)/ }));
    expect(screen.getByText('Cloudflare Workers Docs')).toBeInTheDocument();
    expect(screen.queryByText('SSH Tunnel Command')).not.toBeInTheDocument();

    // Switch back to All, then filter by #Linux tag dropdown
    await user.click(screen.getByRole('button', { name: /^All \(2\)/ }));
    await user.selectOptions(screen.getByLabelText('Filter by topic tag'), 'Linux');
    expect(screen.getByText('SSH Tunnel Command')).toBeInTheDocument();
    expect(screen.queryByText('Cloudflare Workers Docs')).not.toBeInTheDocument();

    // Portable Markdown & JSON export builders preserve content and metadata
    const mdOut = buildMarkdownExport('Test Pack', items);
    expect(mdOut).toContain('## Cloudflare Workers Docs ★');
    expect(mdOut).toContain('ssh -L 5432:localhost:5432 prod');
    const jsonOut = JSON.parse(buildJsonExport('Test Pack', items));
    expect(jsonOut.count).toBe(2);
    expect(jsonOut.resources[0].pinned).toBe(true);
  });

  it('supports To Read, Reference, Pinned Reference, and Archived modes and kicks non-study cards out of Revise', async () => {
    const user = userEvent.setup();

    // 1. On RevisionPage, "Keep as Reference" removes a bookmark/guide out of the flashcard deck in 1 click
    api.get.mockResolvedValueOnce({
      data: [
        {
          id: 'rev-guide',
          title: 'AWS IAM Policy Cheat Sheet',
          topic: 'Cloud',
          categoryId: 'c1',
          category: { name: 'AWS', subject: { name: 'DevOps' } },
        },
      ],
    });
    api.post.mockResolvedValueOnce({ data: { id: 'rev-guide', status: 'reference' } });

    const { unmount } = renderAt(<RevisionPage />, { path: '/revision', route: '/revision' });
    await screen.findByText('AWS IAM Policy Cheat Sheet');
    await user.click(screen.getByRole('button', { name: /Keep as Reference/ }));
    expect(api.post).toHaveBeenCalledWith('/resources/rev-guide/status', { status: 'reference' });
    await waitFor(() => expect(screen.queryByText('AWS IAM Policy Cheat Sheet')).not.toBeInTheDocument());
    unmount();

    // 2. In LibraryPage, filters by To Read, ★ Pinned Reference, and Archived, and switches card modes inline
    api.get.mockResolvedValue({
      data: [
        {
          id: 'ref-1',
          title: 'Nginx Reverse Proxy Snippet',
          topic: 'Infra',
          pinned: true,
          status: 'reference',
          categoryId: 'c1',
          category: { name: 'Configs', subject: { name: 'Ops' } },
        },
        {
          id: 'read-1',
          title: 'DynamoDB Paper',
          topic: 'Papers',
          pinned: false,
          status: 'to_read',
          url: 'https://example.com/dynamodb',
          categoryId: 'c2',
          category: { name: 'Reading', subject: { name: 'Research' } },
        },
        {
          id: 'arch-1',
          title: 'Old Setup Log',
          topic: null,
          pinned: false,
          status: 'archived',
          categoryId: 'c2',
          category: { name: 'Reading', subject: { name: 'Research' } },
        },
      ],
    });

    renderAt(<LibraryPage />, { path: '/library', route: '/library' });
    expect(await screen.findByText('Nginx Reverse Proxy Snippet')).toBeInTheDocument();
    expect(screen.getByText('pinned reference')).toBeInTheDocument();
    expect(screen.getByText('to read')).toBeInTheDocument();

    // Filter to ★ Pinned Reference via compact workflow mode dropdown
    await user.selectOptions(screen.getByLabelText('Filter by workflow mode'), 'pinned_ref');
    expect(screen.getByText('Nginx Reverse Proxy Snippet')).toBeInTheDocument();
    expect(screen.queryByText('DynamoDB Paper')).not.toBeInTheDocument();

    // Filter to To Read and archive DynamoDB Paper after reading
    await user.selectOptions(screen.getByLabelText('Filter by workflow mode'), 'to_read');
    expect(screen.getByText('DynamoDB Paper')).toBeInTheDocument();
    api.post.mockResolvedValueOnce({ data: { id: 'read-1', status: 'archived' } });
    await user.selectOptions(screen.getByLabelText('Mode for DynamoDB Paper'), 'archived');
    expect(api.post).toHaveBeenCalledWith('/resources/read-1/status', { status: 'archived' });
    await waitFor(() => expect(screen.queryByText('DynamoDB Paper')).not.toBeInTheDocument());
  });

  it('pre-fills Web Clipper (/capture?url=&title=&note=) and generates a valid bookmarklet', async () => {
    const user = userEvent.setup();
    const bm = buildClipperBookmarklet('https://prepall.example.com');
    expect(bm).toContain('javascript:void');
    expect(bm).toContain('/capture?url=');

    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValueOnce({
      data: {
        id: 'clip-1',
        title: 'PostgreSQL MVCC Internals',
        summary: 'Explains tuple visibility and vacuuming.',
        category: { id: 'c-in', name: 'Unsorted', subject: { name: 'Quick Inbox' } },
      },
    });

    renderAt(<CapturePage />, {
      path: '/capture?url=https%3A%2F%2Fpostgres.org%2Fmvcc&title=PostgreSQL%20MVCC%20Internals&note=xmin%20and%20xmax%20snapshot%20rules',
      route: '/capture',
    });

    expect(await screen.findByLabelText('Webpage URL')).toHaveValue('https://postgres.org/mvcc');
    expect(screen.getByLabelText('Webpage title')).toHaveValue('PostgreSQL MVCC Internals');
    expect(screen.getByLabelText('Clipped notes')).toHaveValue('xmin and xmax snapshot rules');

    await user.click(screen.getByRole('button', { name: /Clip to PrepAll/ }));
    expect(api.post).toHaveBeenCalledWith('/inbox/capture', {
      title: 'PostgreSQL MVCC Internals',
      url: 'https://postgres.org/mvcc',
      content: 'xmin and xmax snapshot rules',
    });
    expect(await screen.findByRole('status')).toHaveTextContent(/Clipped “PostgreSQL MVCC Internals”/);
  });

  it('shares a folder in CategoryPage and clones a public SharedFolderPage pack', async () => {
    const user = userEvent.setup();
    api.get.mockImplementation(async (url) => {
      if (url === '/categories/c1/resources') return { data: [] };
      if (url === '/categories/c1/share') return { data: { shared: false, token: null } };
      return { data: [] };
    });
    api.post.mockResolvedValueOnce({ data: { shared: true, token: 'sharetoken123456' } });

    const { unmount } = renderAt(<CategoryPage />, { path: '/categories/c1', route: '/categories/:categoryId' });
    await screen.findByText('No resources yet');
    await user.click(screen.getByRole('button', { name: /Share Folder/ }));
    await user.click(await screen.findByRole('button', { name: /Create Public Link/ }));

    expect(api.post).toHaveBeenCalledWith('/categories/c1/share');
    expect(await screen.findByLabelText('Public share URL')).toHaveValue(
      `${window.location.origin}/share/sharetoken123456`,
    );
    unmount();

    // Signed-in visitor opens /share/:token and clones it to their desk
    api.get.mockResolvedValueOnce({
      data: {
        token: 'sharetoken123456',
        subjectName: 'System Design',
        categoryName: 'Caching Pack',
        count: 1,
        resources: [{ id: 'sr1', title: 'Write-Through vs Write-Back', topic: 'Cache', content: 'Latency vs durability.' }],
      },
    });
    api.post.mockResolvedValueOnce({
      data: { categoryId: 'cloned-cat-9', categoryName: 'Caching Pack', subjectName: 'System Design', count: 1 },
    });

    renderAt(<SharedFolderPage />, { path: '/share/sharetoken123456', route: '/share/:token' });
    expect(await screen.findByText('Caching Pack')).toBeInTheDocument();
    expect(screen.getByText('Write-Through vs Write-Back')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Copy Folder to My PrepAll/ }));
    expect(api.post).toHaveBeenCalledWith('/public/shares/sharetoken123456/clone');
    expect(await screen.findByTestId('elsewhere')).toBeInTheDocument();
  });

  it('supports Active-Recall Flip-Card mode (Space + 1-4 keys) on Revise and 25m Desk Focus Timer in Shell', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({
      data: [
        {
          id: 'flip-1',
          title: 'Q: Time complexity of heapify?',
          topic: 'Heaps',
          content: 'Bottom-up Floyd build-heap runs in O(n) time.',
          categoryId: 'c1',
          category: { name: 'Trees', subject: { name: 'DSA' } },
        },
      ],
    });
    api.post.mockResolvedValue({ data: {} });

    renderAt(<RevisionPage />, { path: '/revision', route: '/revision' });
    expect(await screen.findByText('Bottom-up Floyd build-heap runs in O(n) time.')).toBeInTheDocument();

    // Toggle Active Recall Flip Mode ON -> answer hides immediately
    await user.click(screen.getByRole('button', { name: /Active Recall \(Flip Cards\)/ }));
    expect(screen.queryByText('Bottom-up Floyd build-heap runs in O(n) time.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reveal Answer \(Space\)/ })).toBeInTheDocument();

    // Press Space to reveal answer, then press '3' (Good) to rate via keyboard
    await user.keyboard(' ');
    expect(await screen.findByText('Bottom-up Floyd build-heap runs in O(n) time.')).toBeInTheDocument();
    await user.keyboard('3');
    expect(api.post).toHaveBeenCalledWith('/categories/c1/resources/flip-1/rate', { rating: 'good' });

    // Open Desk Focus Timer from folio bar, switch preset, and start timer
    await user.click(screen.getByRole('button', { name: 'Toggle Focus Timer' }));
    const timerRegion = await screen.findByRole('region', { name: 'Desk Focus Timer' });
    expect(within(timerRegion).getByText('25:00')).toBeInTheDocument();
    await user.click(within(timerRegion).getByRole('button', { name: '45m Deep Work' }));
    expect(within(timerRegion).getByText('45:00')).toBeInTheDocument();
    await user.click(within(timerRegion).getByRole('button', { name: /Start Focus/ }));
    expect(within(timerRegion).getByRole('button', { name: /Pause/ })).toBeInTheDocument();
  });
});
