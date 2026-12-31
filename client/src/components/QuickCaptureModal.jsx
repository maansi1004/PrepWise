import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Zap, Paperclip, X, FolderOpen } from 'lucide-react';
import api from '../api/axios';
import { errorMessage } from '../lib/format';
import BookmarkletBar from './BookmarkletBar';

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.gif,.webp,.avif,.bmp,.txt,.md,.csv,.docx,.pptx,.xlsx';

export default function QuickCaptureModal({ open, onClose }) {
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [content, setContent] = useState('');
  const [url, setUrl] = useState('');
  const [mode, setMode] = useState('to_read');
  const [file, setFile] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [subjectId, setSubjectId] = useState('');
  const [categories, setCategories] = useState([]);
  const [categoryId, setCategoryId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedCard, setSavedCard] = useState(null);

  // Lazy-load subjects only when the modal opens (zero mount network calls).
  useEffect(() => {
    if (!open) return;
    setError('');
    setSavedCard(null);
    api.get('/subjects')
      .then((res) => { if (Array.isArray(res.data)) setSubjects(res.data); })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open || !subjectId) {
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
  }, [open, subjectId]);

  if (!open) return null;

  const resetFields = () => {
    setTitle('');
    setTopic('');
    setContent('');
    setUrl('');
    setMode('to_read');
    setFile(null);
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() && !content.trim() && !url.trim() && !file) {
      setError('Drop a link, note, snippet, file, or title to capture.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      let res;
      if (file) {
        const data = new FormData();
        if (title.trim()) data.append('title', title.trim());
        if (topic.trim()) data.append('topic', topic.trim());
        if (content.trim()) data.append('content', content.trim());
        if (url.trim()) data.append('url', url.trim());
        if (categoryId) data.append('categoryId', categoryId);
        if (mode !== 'to_read') data.append('status', mode);
        data.append('file', file);
        res = await api.post('/inbox/capture', data);
      } else {
        const payload = {};
        if (title.trim()) payload.title = title.trim();
        if (topic.trim()) payload.topic = topic.trim();
        if (content.trim()) payload.content = content.trim();
        if (url.trim()) payload.url = url.trim();
        if (categoryId) payload.categoryId = categoryId;
        if (mode !== 'to_read') payload.status = mode;
        res = await api.post('/inbox/capture', payload);
      }
      setSavedCard(res.data);
      resetFields();
      window.dispatchEvent(new CustomEvent('prepall:captured', { detail: res.data }));
    } catch (err) {
      setError(errorMessage(err, 'Could not capture resource'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="capture-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Capture"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="capture-modal">
        <div className="capture-header">
          <div className="capture-heading">
            <Zap size={18} />
            <span>Quick Capture</span>
            <span className="search-kbd">Ctrl+K</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Close Quick Capture"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>
        <p className="capture-subtitle">
          Drop any scattered link, command snippet, thought, or file in seconds — leave the folder on <strong>Quick Inbox</strong> to file it later.
        </p>

        {error && <div className="alert" role="alert">{error}</div>}
        {savedCard && (
          <div className="auth-notice capture-saved-banner" role="status">
            <span>
              Saved <strong>{savedCard.title}</strong> to{' '}
              <strong>
                {savedCard.category?.subject?.name} &rarr; {savedCard.category?.name}
              </strong>
              .
            </span>
            {savedCard.category?.id && (
              <Link
                to={`/categories/${savedCard.category.id}`}
                className="btn btn-ghost btn-sm icon-btn"
                onClick={onClose}
              >
                <FolderOpen size={13} /> Open folder
              </Link>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="form-row">
          <div className="form-split">
            <div>
              <span className="field-label">Destination</span>
              <select
                className="input"
                aria-label="Capture subject"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
              >
                <option value="">Quick Inbox → Unsorted (instant drop)</option>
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
                  aria-label="Capture folder"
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
                <span className="field-label">Card Mode</span>
                <select
                  className="input"
                  aria-label="Capture mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                >
                  <option value="to_read">To Read (Read Later · skips Revise)</option>
                  <option value="reference">Reference (Keep handy · skips Revise)</option>
                  <option value="study">Study Card (Include in Revise deck)</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
            )}
          </div>

          <div className="form-split">
            <div>
              <span className="field-label">Title (optional — auto-filled if blank)</span>
              <input
                className="input"
                placeholder="Auto-detected from URL, file, or note..."
                aria-label="Capture title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div>
              <span className="field-label">Link / URL (optional)</span>
              <input
                className="input"
                placeholder="https://... (auto-summarized & searchable)"
                aria-label="Capture URL"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </div>
          </div>

          <div>
            <span className="field-label">Note, Markdown, or ```code``` Snippet</span>
            <textarea
              className="textarea"
              placeholder="Paste a snippet, terminal command, checklist, or quick brain-dump..."
              aria-label="Capture note"
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </div>

          <label className="file-input-label">
            <Paperclip size={16} />
            <span>
              {file
                ? file.name
                : 'Clip a file or screenshot (PDF, image, Office doc, Markdown, CSV)'}
            </span>
            <input
              type="file"
              aria-label="Capture file"
              accept={ACCEPT}
              style={{ display: 'none' }}
              onChange={(e) => setFile(e.target.files[0] || null)}
            />
          </label>

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Done
            </button>
            <button type="submit" className="btn btn-primary icon-btn" disabled={saving}>
              <Zap size={14} /> {saving ? 'Capturing...' : 'Save to Desk'}
            </button>
          </div>
        </form>

        <BookmarkletBar onNavigate={onClose} />
      </div>
    </div>
  );
}
