import { useState, useEffect, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import {
  Plus, Pencil, CheckCircle2, Trash2, Sparkles, Inbox, Search, StickyNote, Link2, FileText,
  Image, Paperclip, Presentation, FileSpreadsheet, Layers, Brain, Flame,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import Shell from '../components/Shell';
import ResourceBody from '../components/ResourceBody';
import { errorMessage, reviewLabel, isMarkedOrDue } from '../lib/format';
import { syncCategoryResources, syncResourceRating, removeMarkedResource } from '../lib/revisionStore';
import { highlightFor } from '../lib/theme';

const EMPTY = { title: '', topic: '', content: '', url: '' };
const RATINGS = [
  ['again', 'Again', 'rate-again'],
  ['hard', 'Hard', 'rate-hard'],
  ['good', 'Good', 'rate-good'],
  ['easy', 'Easy', 'rate-easy'],
];
const ACCEPT = '.pdf,.png,.jpg,.jpeg,.gif,.webp,.avif,.bmp,.txt,.md,.csv,.docx,.pptx,.xlsx';

function typeOf(r) {
  if (r.mimeType?.startsWith('image/')) return [Image, 'var(--note-lilac)'];
  if (r.mimeType?.includes('presentation') || r.fileName?.toLowerCase().endsWith('.pptx')) {
    return [Presentation, 'var(--note-pink)'];
  }
  if (
    r.mimeType?.includes('spreadsheet') ||
    r.mimeType === 'text/csv' ||
    /\.(xlsx|csv)$/i.test(r.fileName || '')
  ) {
    return [FileSpreadsheet, 'var(--note-green)'];
  }
  if (r.fileName) return [FileText, 'var(--note-orange)'];
  if (r.url) return [Link2, 'var(--note-blue)'];
  return [StickyNote, 'var(--note-yellow)'];
}

function stampClass(label) {
  if (label === 'marked for review') return 'review-stamp marked';
  if (label === 'due now') return 'review-stamp due';
  if (label === 'not reviewed yet') return 'review-stamp';
  return 'review-stamp fresh';
}

export default function CategoryPage() {
  const { categoryId } = useParams();
  const base = `/categories/${categoryId}/resources`;

  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [onlyMarked, setOnlyMarked] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [summarizingId, setSummarizingId] = useState(null);
  const [flashcardBusyId, setFlashcardBusyId] = useState(null);
  const [ratingOpenId, setRatingOpenId] = useState(null);
  const [error, setError] = useState('');
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');

  const load = () =>
    api.get(base)
      .then((res) => {
        setResources(res.data);
        syncCategoryResources(res.data);
      })
      .catch((err) => setPageError(errorMessage(err, 'Could not load resources')))
      .finally(() => setLoading(false));

  useEffect(() => { load(); }, [categoryId]); // eslint-disable-line react-hooks/exhaustive-deps

  const setField = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY);
    setFile(null);
    setError('');
  };

  const startEdit = (r) => {
    setEditingId(r.id);
    setForm({ title: r.title, topic: r.topic || '', content: r.content || '', url: r.url || '' });
    setFile(null);
    setError('');
    setShowForm(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) { setError('Title is required'); return; }
    setError('');
    setSubmitting(true);
    try {
      if (editingId) {
        await api.patch(`${base}/${editingId}`, form);
      } else {
        const data = new FormData();
        data.append('title', form.title);
        data.append('topic', form.topic);
        if (form.content) data.append('content', form.content);
        if (form.url) data.append('url', form.url);
        if (file) data.append('file', file);
        await api.post(base, data); // axios sets the multipart boundary itself
      }
      await load();
      closeForm();
    } catch (err) {
      setError(errorMessage(err, 'Failed to save resource'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this resource?')) return;
    try {
      await api.delete(`${base}/${id}`);
      setResources((rs) => rs.filter((r) => r.id !== id));
      removeMarkedResource(id);
    } catch (err) {
      setPageError(errorMessage(err, 'Could not delete resource'));
    }
  };

  // Rating is the only way to record a revision: it updates the schedule and the revised date together.
  const handleRate = async (id, rating) => {
    try {
      const res = await api.post(`${base}/${id}/rate`, { rating });
      const existing = resources.find((r) => r.id === id);
      const isFlagged = rating === 'hard' || rating === 'again';
      const fallback = existing
        ? {
            ...existing,
            dateRevised: new Date().toISOString(),
            intervalDays: isFlagged ? 0 : 1,
            nextReviewDate: isFlagged
              ? new Date().toISOString()
              : new Date(Date.now() + 86400000).toISOString(),
          }
        : res.data;
      const updated = res.data?.nextReviewDate ? res.data : fallback;
      setResources((rs) => rs.map((r) => (r.id === id ? updated : r)));
      syncResourceRating(updated);
      setRatingOpenId(null);
      setPageError('');
      setNotice(
        isFlagged
          ? `Marked "${updated.title}" for review — added to Revise & Tasks.`
          : '',
      );
    } catch (err) {
      setPageError(errorMessage(err, 'Could not save your rating'));
    }
  };

  const handleSummarize = async (r) => {
    setSummarizingId(r.id);
    setPageError('');
    setNotice('');
    try {
      const res = await api.post(`${base}/${r.id}/summarize`);
      setResources((rs) => rs.map((x) => (x.id === r.id ? res.data : x)));
    } catch (err) {
      setPageError(errorMessage(err, 'Failed to generate summary'));
    } finally {
      setSummarizingId(null);
    }
  };

  const handleMakeFlashcards = async (r) => {
    setFlashcardBusyId(r.id);
    setPageError('');
    setNotice('');
    try {
      const res = await api.post(`${base}/${r.id}/flashcards`, { count: 4 });
      const cards = Array.isArray(res.data?.cards) ? res.data.cards : [];
      setResources((rs) => [...cards, ...rs]);
      setNotice(`Created ${cards.length} atomic Q&A flashcards from "${r.title}" — ready in Revise!`);
    } catch (err) {
      setPageError(errorMessage(err, 'Failed to generate flashcards'));
    } finally {
      setFlashcardBusyId(null);
    }
  };

  const markedInFolder = useMemo(
    () => resources.filter((r) => isMarkedOrDue(r)).length,
    [resources],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return resources.filter((r) => {
      if (onlyMarked && !isMarkedOrDue(r)) return false;
      if (!q) return true;
      return r.title.toLowerCase().includes(q) || r.topic?.toLowerCase().includes(q);
    });
  }, [resources, search, onlyMarked]);

  return (
    <Shell backTo="/dashboard" backLabel="Subjects" folio="Folder · Index Cards">
      <header className="page-header">
        <h1 className="page-title">Resources</h1>
        <p className="page-subtitle">
          Notes, links, diagrams, Office docs, and PDFs — all AI-summarized and searchable by meaning.
        </p>
      </header>

      {pageError && <div className="alert" role="alert">{pageError}</div>}
      {notice && <div className="auth-notice" role="status">{notice}</div>}

      <div className="toolbar-row">
        <div className="search-box">
          <Search size={17} className="search-icon" />
          <input
            className="input"
            placeholder="Filter cards by title or topic..."
            aria-label="Filter resources"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {!loading && resources.length > 0 && (
          <>
            <span className="section-count">
              {filtered.length} {filtered.length === 1 ? 'card' : 'cards'}
            </span>
            <button
              type="button"
              className={`marked-filter-chip${onlyMarked ? ' active' : ''}${markedInFolder > 0 ? ' has-marked' : ''}`}
              aria-pressed={onlyMarked}
              onClick={() => setOnlyMarked((v) => !v)}
            >
              <Flame size={13} />
              <span>{markedInFolder} marked for review</span>
            </button>
            <Link to={`/prep?mode=quiz&categoryId=${categoryId}`} className="btn btn-ghost btn-sm icon-btn">
              <Brain size={14} /> Quiz folder
            </Link>
          </>
        )}
      </div>

      {loading ? (
        <p className="loading-text">Loading...</p>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true">
            <Inbox size={26} strokeWidth={1.8} />
          </span>
          <span className="empty-state-title">
            {resources.length === 0 ? 'No resources yet' : 'No matches'}
          </span>
          <span>
            {resources.length === 0
              ? 'Clip your first note, link, image, or document card below.'
              : 'Try a different keyword or clear the filter box.'}
          </span>
        </div>
      ) : (
        <div className="resource-list">
          {filtered.map((r, i) => {
            const [TypeIcon, chip] = typeOf(r);
            const label = reviewLabel(r);
            return (
              <div
                key={r.id}
                className={r.fileName ? 'resource-card has-file' : 'resource-card'}
                style={{ '--i': i }}
              >
                <div className="resource-card-header">
                  <span className="type-chip" style={{ '--chip': chip }} aria-hidden="true">
                    <TypeIcon size={15} />
                  </span>
                  <span className="resource-title">{r.title}</span>
                  {r.topic && (
                    <span className="badge" style={{ '--hl': highlightFor(r.topic) }}>
                      {r.topic}
                    </span>
                  )}
                  <span className={stampClass(label)}>{label}</span>
                </div>

                <ResourceBody r={r} />

                <div className="action-row">
                  <button className="btn btn-ghost btn-sm icon-btn" onClick={() => startEdit(r)}>
                    <Pencil size={12} /> Edit
                  </button>
                  <button
                    className="btn btn-ghost btn-sm icon-btn"
                    aria-expanded={ratingOpenId === r.id}
                    onClick={() => setRatingOpenId(ratingOpenId === r.id ? null : r.id)}
                  >
                    <CheckCircle2 size={12} /> Rate recall
                  </button>
                  {(r.fileName || r.url) && (
                    <button
                      className="btn btn-ghost btn-sm icon-btn"
                      disabled={summarizingId === r.id}
                      onClick={() => handleSummarize(r)}
                    >
                      <Sparkles size={12} />{' '}
                      {summarizingId === r.id ? 'Summarizing...' : r.summary ? 'Re-summarize' : 'Get summary'}
                    </button>
                  )}
                  {(r.fileName || r.url || r.content || r.summary) && !r.title.startsWith('Q: ') && (
                    <button
                      className="btn btn-ghost btn-sm icon-btn"
                      disabled={flashcardBusyId === r.id}
                      onClick={() => handleMakeFlashcards(r)}
                    >
                      <Layers size={12} />{' '}
                      {flashcardBusyId === r.id ? 'Creating cards...' : 'Make flashcards'}
                    </button>
                  )}
                  <button className="btn btn-danger btn-sm icon-btn" onClick={() => handleDelete(r.id)}>
                    <Trash2 size={12} /> Delete
                  </button>
                </div>

                {ratingOpenId === r.id && (
                  <div className="rate-row" role="group" aria-label={`Rate your recall of ${r.title}`}>
                    <span className="meta">How well did you know it?</span>
                    {RATINGS.map(([key, text, cls]) => (
                      <button
                        key={key}
                        className={`btn btn-sm ${cls}`}
                        onClick={() => handleRate(r.id, key)}
                      >
                        {text}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!showForm ? (
        <button className="btn btn-primary icon-btn add-resource-btn" onClick={() => setShowForm(true)}>
          <Plus size={16} /> Add Resource
        </button>
      ) : (
        <form onSubmit={handleSubmit} className="form-card form-row" style={{ marginTop: 26 }}>
          <h2 className="form-title">{editingId ? 'Edit index card' : 'New index card'}</h2>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <div className="form-split">
            <div>
              <span className="field-label">Card Title</span>
              <input
                className="input"
                placeholder="e.g. Dijkstra's Algorithm"
                aria-label="Title"
                value={form.title}
                onChange={setField('title')}
              />
            </div>
            <div>
              <span className="field-label">Topic Highlight</span>
              <input
                className="input"
                placeholder="Blank = AI suggests one from your file"
                aria-label="Topic"
                value={form.topic}
                onChange={setField('topic')}
              />
            </div>
          </div>
          <div>
            <span className="field-label">Study Notes</span>
            <textarea
              className="textarea"
              placeholder="Key takeaways, complexities, edge cases, or talking points..."
              aria-label="Content"
              value={form.content}
              onChange={setField('content')}
            />
          </div>
          <div>
            <span className="field-label">Reference URL</span>
            <input
              className="input"
              placeholder="https://... (public articles & GitHub files are auto-summarized & AI-indexed)"
              aria-label="URL"
              value={form.url}
              onChange={setField('url')}
            />
          </div>
          {!editingId && (
            <label className="file-input-label">
              <Paperclip size={17} />
              <span>
                {file
                  ? file.name
                  : 'Attach a file — PDF, image, docx, pptx, xlsx, txt, md, csv (up to 50MB · AI-indexed)'}
              </span>
              <input
                type="file"
                aria-label="File"
                accept={ACCEPT}
                style={{ display: 'none' }}
                onChange={(e) => setFile(e.target.files[0] || null)}
              />
            </label>
          )}
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-primary" type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : editingId ? 'Save Changes' : 'Add Resource'}
            </button>
            <button className="btn btn-ghost" type="button" onClick={closeForm}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </Shell>
  );
}
