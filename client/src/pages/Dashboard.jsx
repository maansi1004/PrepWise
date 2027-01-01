import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus, Search, Pencil, Trash2, BookOpen, Flame, CalendarCheck, NotebookPen, ArrowUpRight, X, Star,
} from 'lucide-react';
import api from '../api/axios';
import Shell from '../components/Shell';
import { useAuth } from '../context/AuthContext';
import { errorMessage, todayLocalISO, isMarkedOrDue } from '../lib/format';
import { syncRevisionQueue } from '../lib/revisionStore';
import { syncReminders, isValidReminderRow } from '../lib/reminderStore';
import { greeting, highlightFor, noteColor, subjectIcon, tilt } from '../lib/theme';

const SUBJECT_PRESETS = ['Quick Inbox', 'Reading List', 'Code & Snippets', 'Work & Research', 'System Design', 'DSA'];

// Keyword and semantic endpoints return different shapes; normalize for one list.
function normalize(mode, r) {
  if (mode === 'meaning') {
    return {
      id: r.id, title: r.title, topic: r.topic, categoryId: r.categoryId,
      path: `${r.subjectName} → ${r.categoryName}`, snippet: r.matchedChunk,
    };
  }
  return {
    id: r.id, title: r.title, topic: r.topic, categoryId: r.categoryId,
    path: `${r.category.subject.name} → ${r.category.name}`, snippet: null,
  };
}

// Stats are non-blocking: any failure simply leaves the metric placeholder intact.
const fetchList = (url) => Promise.resolve()
  .then(() => api.get(url))
  .then((res) => (Array.isArray(res?.data) ? res.data : null))
  .catch(() => null);

export default function Dashboard() {
  const { user } = useAuth();
  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [stats, setStats] = useState({ due: null, unreviewed: 0, today: null });
  const [pinnedCards, setPinnedCards] = useState([]);
  const [toReadCount, setToReadCount] = useState(0);

  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('keyword'); // 'keyword' | 'meaning'
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const requestId = useRef(0);
  const searchRef = useRef(null);
  const subjectInputRef = useRef(null);

  useEffect(() => {
    api.get('/subjects')
      .then((res) => setSubjects(res.data))
      .catch((err) => setError(errorMessage(err, 'Could not load subjects')))
      .finally(() => setLoading(false));

    let alive = true;
    Promise.all([
      fetchList('/revision'),
      fetchList('/tasks'),
      fetchList('/resources?pinned=true'),
      fetchList('/resources?status=to_read'),
      fetchList('/reminders'),
    ]).then(([due, tasks, pinned, toRead, reminders]) => {
      if (!alive) return;
      if (due) syncRevisionQueue(due);
      if (Array.isArray(reminders)) {
        const validReminders = reminders.filter(isValidReminderRow);
        if (validReminders.length > 0) {
          syncReminders(validReminders, user?.id || user?.email || 'guest');
        }
      }
      const validDue = due ? due.filter((r) => r && r.categoryId) : null;
      const marked = validDue ? validDue.filter((r) => isMarkedOrDue(r)).length : null;
      const unreviewed = validDue && marked !== null ? Math.max(0, validDue.length - marked) : 0;
      const today = todayLocalISO();
      const todays = tasks?.filter((t) => typeof t.date === 'string' && t.date.slice(0, 10) === today);
      setStats({
        due: marked,
        unreviewed,
        today: todays ? { done: todays.filter((t) => t.completed).length, total: todays.length } : null,
      });
      if (Array.isArray(pinned)) {
        setPinnedCards(pinned.filter((r) => r && r.pinned === true && r.categoryId).slice(0, 6));
      }
      if (Array.isArray(toRead)) {
        setToReadCount(toRead.filter((r) => r && r.status === 'to_read' && r.categoryId).length);
      }
    });
    return () => { alive = false; };
  }, []);

  // Press "/" anywhere outside text inputs to jump straight into global search.
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults(null);
      setSearchError('');
      setSearching(false);
      return undefined;
    }
    setSearching(true);
    const id = ++requestId.current;
    const timeout = setTimeout(async () => {
      try {
        const path = mode === 'meaning' ? '/search/semantic' : '/search';
        const res = await api.get(`${path}?q=${encodeURIComponent(q)}`);
        if (id !== requestId.current) return;
        setResults(res.data.map((r) => normalize(mode, r)));
        setSearchError('');
      } catch (err) {
        if (id !== requestId.current) return;
        setResults([]);
        setSearchError(errorMessage(err, 'Search failed'));
      } finally {
        if (id === requestId.current) setSearching(false);
      }
    }, 350);
    return () => clearTimeout(timeout);
  }, [query, mode]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const res = await api.post('/subjects', { name: newName });
      setSubjects((s) => [...s, res.data]);
      setNewName('');
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'Could not create subject'));
    }
  };

  const saveEdit = async (id) => {
    if (!editName.trim()) return;
    try {
      const res = await api.patch(`/subjects/${id}`, { name: editName });
      setSubjects((s) => s.map((x) => (x.id === id ? res.data : x)));
      setEditingId(null);
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'Could not rename subject'));
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this subject and everything in it?')) return;
    try {
      await api.delete(`/subjects/${id}`);
      setSubjects((s) => s.filter((x) => x.id !== id));
    } catch (err) {
      setError(errorMessage(err, 'Could not delete subject'));
    }
  };

  const pickPreset = (preset) => {
    setNewName(preset);
    subjectInputRef.current?.focus();
  };

  const firstName = user?.email?.split('@')[0];
  const dateLine = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <Shell folio="Index · Subjects">
      <header className="page-header">
        <p className="kicker">
          {dateLine} · {greeting()}{firstName ? <>, <strong>{firstName}</strong></> : ''}
        </p>
        <h1 className="page-title">Your Subjects</h1>
        <p className="page-subtitle">
          Your personal hub for scattered links, documents, snippets, notes, and study topics — organized into spaces and searchable across your entire desk.
        </p>
      </header>

      <div className="stats">
        <div className="stat" style={{ '--note': 'var(--note-yellow)', '--tilt': '-0.9deg', '--i': 0 }}>
          <div className="stat-top">
            <span className="stat-value">{loading ? '–' : subjects.length}</span>
            <span className="stat-icon-wrap" aria-hidden="true"><BookOpen size={18} /></span>
          </div>
          <span className="stat-label">Subjects in notebook</span>
        </div>

        <Link to="/revision" className="stat" style={{ '--note': 'var(--note-pink)', '--tilt': '0.8deg', '--i': 1 }}>
          <div className="stat-top">
            <span className="stat-value">{stats.due ?? '–'}</span>
            <span className="stat-icon-wrap" aria-hidden="true"><Flame size={18} /></span>
          </div>
          <div>
            <span className="stat-label">Cards marked for review</span>
            <span className="stat-cta">
              {stats.unreviewed > 0 ? `+${stats.unreviewed} new in deck · Review →` : 'Review deck →'}
            </span>
          </div>
        </Link>

        <Link to="/tasks" className="stat" style={{ '--note': 'var(--note-green)', '--tilt': '-0.5deg', '--i': 2 }}>
          <div className="stat-top">
            <span className="stat-value">
              {stats.today ? <>{stats.today.done}<small>/{stats.today.total}</small></> : '–'}
            </span>
            <span className="stat-icon-wrap" aria-hidden="true"><CalendarCheck size={18} /></span>
          </div>
          <div>
            <span className="stat-label">To-dos done today</span>
            <span className="stat-cta">
              {stats.due > 0 ? `+${stats.due} marked for revision · Open →` : 'Open planner →'}
            </span>
          </div>
        </Link>
      </div>

      {error && <div className="alert" role="alert">{error}</div>}

      <div className="search-panel">
        <div className="search-row">
          <div className="search-box">
            <Search size={17} className="search-icon" />
            <input
              ref={searchRef}
              className="input"
              placeholder="Search notes, PDFs, and links across all subjects..."
              aria-label="Search all resources"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query ? (
              <button
                type="button"
                className="search-clear"
                aria-label="Clear search"
                onClick={() => setQuery('')}
              >
                <X size={13} />
              </button>
            ) : (
              <span className="search-kbd" aria-hidden="true">/</span>
            )}
          </div>
          <div className="segmented" role="group" aria-label="Search mode">
            <button
              type="button"
              className={mode === 'keyword' ? 'active' : ''}
              aria-pressed={mode === 'keyword'}
              onClick={() => setMode('keyword')}
            >
              Keyword
            </button>
            <button
              type="button"
              className={mode === 'meaning' ? 'active' : ''}
              aria-pressed={mode === 'meaning'}
              onClick={() => setMode('meaning')}
            >
              By meaning
            </button>
          </div>
        </div>

        {results !== null && (
          <div className="results">
            <p className="results-count">
              {searching ? 'Searching...' : searchError || `${results.length} result${results.length !== 1 ? 's' : ''}`}
            </p>
            {results.length > 0 && (
              <div className="resource-list">
                {results.map((r, i) => (
                  <Link
                    key={r.id}
                    to={`/categories/${r.categoryId}`}
                    className="resource-card result-card"
                    style={{ '--i': i }}
                  >
                    <div className="resource-card-header">
                      <span className="resource-title">{r.title}</span>
                      {r.topic && (
                        <span className="badge" style={{ '--hl': highlightFor(r.topic) }}>
                          {r.topic}
                        </span>
                      )}
                    </div>
                    <span className="meta">{r.path}</span>
                    {r.snippet && (
                      <p className="snippet">
                        {r.snippet.length > 180 ? `${r.snippet.slice(0, 180)}…` : r.snippet}
                      </p>
                    )}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {(pinnedCards.length > 0 || toReadCount > 0) && (
        <section className="pinned-desk-section" aria-label="Pinned Favorites">
          <div className="pinned-desk-head">
            <h2 className="section-label" style={{ margin: 0 }}>
              <Star size={20} />
              <span>Pinned &amp; Read Later</span>
              {pinnedCards.length > 0 && <span className="section-count">{pinnedCards.length} pinned</span>}
            </h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {toReadCount > 0 && (
                <Link to="/library?status=to_read" className="btn btn-ghost btn-sm icon-btn">
                  To Read ({toReadCount}) &rarr;
                </Link>
              )}
              <Link to="/library?filter=pinned" className="btn btn-ghost btn-sm icon-btn">
                View Library &rarr;
              </Link>
            </div>
          </div>
          {pinnedCards.length > 0 && (
            <div className="pinned-grid">
              {pinnedCards.map((r) => (
                <Link
                  key={r.id}
                  to={`/categories/${r.categoryId}`}
                  className="pinned-mini-card"
                >
                  <div className="pinned-mini-top">
                    <Star size={13} className="pin-star-filled" />
                    <span className="pinned-mini-title">{r.title}</span>
                    {r.status === 'reference' && (
                      <span className="review-stamp reference" style={{ marginLeft: 0 }}>
                        Reference
                      </span>
                    )}
                    {r.topic && (
                      <span className="badge" style={{ '--hl': highlightFor(r.topic) }}>
                        {r.topic}
                      </span>
                    )}
                  </div>
                  {r.category?.subject?.name && (
                    <span className="meta">
                      {r.category.subject.name} &rarr; {r.category.name}
                    </span>
                  )}
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      <h2 className="section-label">
        <NotebookPen size={22} />
        <span>Subjects</span>
        {!loading && subjects.length > 0 && (
          <span className="section-count">{subjects.length}</span>
        )}
      </h2>

      <form onSubmit={handleCreate} className="form-inline" style={{ marginBottom: 26 }}>
        <input
          ref={subjectInputRef}
          className="input"
          placeholder="New subject, e.g. DSA, System Design, Operating Systems"
          aria-label="New subject name"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
        />
        <button className="btn btn-primary icon-btn" type="submit">
          <Plus size={16} /> Add Subject
        </button>
      </form>

      {loading ? (
        <p className="loading-text">Loading...</p>
      ) : subjects.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true">
            <NotebookPen size={26} strokeWidth={1.8} />
          </span>
          <span className="empty-state-title">A fresh study notebook</span>
          <span>No subjects yet — add your first one above or pick a starter topic below.</span>
          <div className="preset-row">
            {SUBJECT_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className="preset-chip"
                onClick={() => pickPreset(preset)}
              >
                + {preset}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="card-grid">
          {subjects.map((s, i) => {
            const Icon = subjectIcon(s.name);
            return (
              <div
                key={s.id}
                className="subject-card"
                style={{ '--note': noteColor(i), '--tilt': tilt(i), '--i': i }}
              >
                <span className="subject-card-tab" aria-hidden="true" />
                {editingId === s.id ? (
                  <div>
                    <input
                      className="input"
                      aria-label="Subject name"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      style={{ marginBottom: 10 }}
                      autoFocus
                    />
                    <div className="card-actions">
                      <button className="btn btn-primary btn-sm" onClick={() => saveEdit(s.id)}>Save</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => setEditingId(null)}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <Link to={`/subjects/${s.id}`} className="plain-link">
                      <div className="subject-card-top">
                        <span className="subject-icon"><Icon size={20} /></span>
                        <span className="subject-index">#{String(i + 1).padStart(2, '0')}</span>
                      </div>
                      <span className="subject-card-name">{s.name}</span>
                      <span className="subject-card-meta">
                        Open notebook <ArrowUpRight size={13} />
                      </span>
                    </Link>
                    <div className="card-actions">
                      <button
                        className="btn btn-ghost btn-sm icon-btn"
                        onClick={() => { setEditingId(s.id); setEditName(s.name); }}
                      >
                        <Pencil size={12} /> Rename
                      </button>
                      <button
                        className="btn btn-danger btn-sm icon-btn"
                        onClick={() => handleDelete(s.id)}
                      >
                        <Trash2 size={12} /> Delete
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Shell>
  );
}
