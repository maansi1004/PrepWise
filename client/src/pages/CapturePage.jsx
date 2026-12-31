import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bookmark, Zap, FolderOpen, Layers } from 'lucide-react';
import api from '../api/axios';
import Shell from '../components/Shell';
import BookmarkletBar from '../components/BookmarkletBar';
import { errorMessage } from '../lib/format';

export default function CapturePage() {
  const [searchParams] = useSearchParams();

  const [url, setUrl] = useState(searchParams.get('url') || '');
  const [title, setTitle] = useState(searchParams.get('title') || '');
  const [content, setContent] = useState(searchParams.get('note') || searchParams.get('text') || '');
  const [topic, setTopic] = useState(searchParams.get('tag') || '');
  const [mode, setMode] = useState(searchParams.get('mode') || 'to_read');

  const [subjects, setSubjects] = useState([]);
  const [subjectId, setSubjectId] = useState('');
  const [categories, setCategories] = useState([]);
  const [categoryId, setCategoryId] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedCard, setSavedCard] = useState(null);

  useEffect(() => {
    api.get('/subjects')
      .then((res) => { if (Array.isArray(res.data)) setSubjects(res.data); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!subjectId) {
      setCategories([]);
      setCategoryId('');
      return;
    }
    api.get(`/subjects/${subjectId}/categories`)
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : [];
        setCategories(list);
        setCategoryId(list[0]?.id || '');
      })
      .catch(() => setCategories([]));
  }, [subjectId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!url.trim() && !title.trim() && !content.trim()) {
      setError('Provide a URL, title, or note to clip.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {};
      if (title.trim()) payload.title = title.trim();
      if (url.trim()) payload.url = url.trim();
      if (content.trim()) payload.content = content.trim();
      if (topic.trim()) payload.topic = topic.trim();
      if (categoryId) payload.categoryId = categoryId;
      if (mode && mode !== 'to_read') payload.status = mode;

      const res = await api.post('/inbox/capture', payload);
      setSavedCard(res.data);
      window.dispatchEvent(new CustomEvent('prepall:captured', { detail: res.data }));
    } catch (err) {
      setError(errorMessage(err, 'Could not clip webpage to your desk'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Shell backTo="/library" backLabel="All Resources" folio="Web Clipper · Quick Drop">
      <header className="page-header">
        <h1 className="page-title">Web Clipper</h1>
        <p className="page-subtitle">
          Clip any article, GitHub file, documentation page, or highlighted quote straight into your PrepAll desk — auto-summarized and searchable by meaning.
        </p>
      </header>

      <BookmarkletBar />

      {error && <div className="alert" role="alert">{error}</div>}

      {savedCard ? (
        <div className="form-card clipper-success-card" role="status">
          <div className="clipper-success-head">
            <Bookmark size={20} />
            <div>
              <h2 className="form-title" style={{ margin: 0 }}>
                Clipped &ldquo;{savedCard.title}&rdquo;
              </h2>
              <span className="meta">
                Filed in <strong>{savedCard.category?.subject?.name} &rarr; {savedCard.category?.name}</strong>
                {savedCard.summary ? ' · AI summary generated' : ''}
              </span>
            </div>
          </div>
          {savedCard.summary && (
            <p className="resource-content resource-summary">{savedCard.summary}</p>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
            {savedCard.category?.id && (
              <Link to={`/categories/${savedCard.category.id}`} className="btn btn-primary btn-sm icon-btn">
                <FolderOpen size={14} /> Open Folder
              </Link>
            )}
            <Link to="/library" className="btn btn-ghost btn-sm icon-btn">
              <Layers size={14} /> View All Resources
            </Link>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setSavedCard(null);
                setUrl('');
                setTitle('');
                setContent('');
                setTopic('');
              }}
            >
              Clip Another Page
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="form-card form-row">
          <div className="form-split">
            <div>
              <span className="field-label">Webpage URL</span>
              <input
                className="input"
                placeholder="https://..."
                aria-label="Webpage URL"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </div>
            <div>
              <span className="field-label">Page Title (optional — auto-detected)</span>
              <input
                className="input"
                placeholder="Auto-filled from webpage..."
                aria-label="Webpage title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
          </div>

          <div className="form-split">
            <div>
              <span className="field-label">Destination</span>
              <select
                className="input"
                aria-label="Clipper subject"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
              >
                <option value="">Quick Inbox → Unsorted</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            {subjectId ? (
              <div>
                <span className="field-label">Folder</span>
                <select
                  className="input"
                  aria-label="Clipper folder"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <span className="field-label">Topic / Tag (optional)</span>
                <input
                  className="input"
                  placeholder="Blank = AI auto-tags"
                  aria-label="Clipper tag"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="form-split">
            <div>
              <span className="field-label">Card Mode</span>
              <select
                className="input"
                aria-label="Clipper mode"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="to_read">To Read (Read Later · skips Revise)</option>
                <option value="reference">Reference (Keep handy · skips Revise)</option>
                <option value="study">Study Card (Include in Revise deck)</option>
              </select>
            </div>
          </div>

          <div>
            <span className="field-label">Highlighted Quote, Notes, or Snippet (optional)</span>
            <textarea
              className="textarea"
              placeholder="Any text you highlighted on the page appears here automatically..."
              aria-label="Clipped notes"
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <button type="submit" className="btn btn-primary icon-btn" disabled={saving}>
              <Zap size={15} /> {saving ? 'Clipping & Summarizing...' : 'Clip to PrepAll'}
            </button>
          </div>
        </form>
      )}
    </Shell>
  );
}
