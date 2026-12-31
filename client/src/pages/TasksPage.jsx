import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2, ListTodo, Flame, RefreshCw, FolderOpen } from 'lucide-react';
import api from '../api/axios';
import Shell from '../components/Shell';
import {
  errorMessage, todayLocalISO, formatDay, isMarkedOrDue, isMarkedForReview, reviewLabel,
} from '../lib/format';
import { syncRevisionQueue, syncResourceRating } from '../lib/revisionStore';
import { highlightFor } from '../lib/theme';

export default function TasksPage() {
  const [tasks, setTasks] = useState([]);
  const [revisionItems, setRevisionItems] = useState([]);
  const [completingId, setCompletingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayLocalISO());

  useEffect(() => {
    let alive = true;
    api.get('/tasks')
      .then((res) => { if (alive) setTasks(res.data); })
      .catch((err) => { if (alive) setError(errorMessage(err, 'Could not load tasks')); })
      .finally(() => { if (alive) setLoading(false); });

    Promise.resolve()
      .then(() => api.get('/revision'))
      .then((res) => {
        if (!alive || !Array.isArray(res?.data)) return;
        syncRevisionQueue(res.data);
        setRevisionItems(res.data.filter((r) => r?.categoryId && isMarkedOrDue(r)));
      })
      .catch(() => {});

    return () => { alive = false; };
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      const res = await api.post('/tasks', { title, date });
      setTasks((t) => [...t, res.data].sort((a, b) => a.date.localeCompare(b.date)));
      setTitle('');
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'Could not add task'));
    }
  };

  const handleToggle = async (id) => {
    try {
      const res = await api.patch(`/tasks/${id}/toggle`);
      setTasks((t) => t.map((x) => (x.id === id ? res.data : x)));
    } catch (err) {
      setError(errorMessage(err, 'Could not update task'));
    }
  };

  const handleDelete = async (id) => {
    try {
      await api.delete(`/tasks/${id}`);
      setTasks((t) => t.filter((x) => x.id !== id));
    } catch (err) {
      setError(errorMessage(err, 'Could not delete task'));
    }
  };

  const handleCompleteRevision = async (r) => {
    setCompletingId(r.id);
    setError('');
    try {
      const res = await api.post(`/categories/${r.categoryId}/resources/${r.id}/rate`, { rating: 'good' });
      const updated = res?.data?.nextReviewDate
        ? res.data
        : {
            ...r,
            dateRevised: new Date().toISOString(),
            intervalDays: 1,
            nextReviewDate: new Date(Date.now() + 86400000).toISOString(),
          };
      syncResourceRating(updated);
      setRevisionItems((items) => items.filter((x) => x.id !== r.id));
    } catch (err) {
      setError(errorMessage(err, 'Could not mark card as revised'));
    } finally {
      setCompletingId(null);
    }
  };

  const grouped = tasks.reduce((acc, t) => {
    const day = t.date.slice(0, 10);
    (acc[day] ||= []).push(t);
    return acc;
  }, {});
  const days = Object.keys(grouped).sort();
  const today = todayLocalISO();
  const doneCount = tasks.filter((t) => t.completed).length;
  const pct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;

  return (
    <Shell backTo="/dashboard" backLabel="Subjects" folio="Daily Study Planner">
      <header className="page-header">
        <h1 className="page-title">Tasks</h1>
        <p className="page-subtitle">
          {tasks.length ? `${doneCount} of ${tasks.length} done` : 'Plan your prep day by day.'}
        </p>
      </header>

      {tasks.length > 0 && (
        <div className="progress-wrap" aria-hidden="true">
          <div className="progress">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <span className="progress-label">{pct}% complete</span>
        </div>
      )}

      {error && <div className="alert" role="alert">{error}</div>}

      <form onSubmit={handleCreate} className="form-card task-form">
        <input
          className="input"
          placeholder="What's next? e.g. Revise graph traversals, mock system design"
          aria-label="Task title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          className="input"
          type="date"
          aria-label="Task date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <button className="btn btn-primary icon-btn" type="submit">
          <Plus size={16} /> Add Task
        </button>
      </form>

      {!loading && revisionItems.length > 0 && (
        <section className="revision-todo-section" aria-label="Marked for Revision">
          <div className="revision-todo-header">
            <div className="revision-todo-heading">
              <Flame size={20} />
              <span>Marked for Revision</span>
              <span className="section-count">{revisionItems.length}</span>
            </div>
            <Link to="/revision" className="btn btn-ghost btn-sm icon-btn">
              <RefreshCw size={13} /> Open Revise Deck
            </Link>
          </div>
          <p className="revision-todo-caption">
            Cards rated Hard / Again or due for review. Check off a card once you&apos;ve revised it.
          </p>
          <div className="task-list">
            {revisionItems.map((r) => {
              const label = reviewLabel(r);
              const path = r.category?.subject?.name && r.category?.name
                ? `${r.category.subject.name} → ${r.category.name}`
                : null;
              return (
                <div key={r.id} className="task-row revision-todo-row">
                  <input
                    type="checkbox"
                    aria-label={`Mark "${r.title}" revised`}
                    checked={false}
                    disabled={completingId === r.id}
                    onChange={() => handleCompleteRevision(r)}
                  />
                  <div className="revision-todo-main">
                    <div className="revision-todo-title-row">
                      <span className="task-title">{r.title}</span>
                      {r.topic && (
                        <span className="badge" style={{ '--hl': highlightFor(r.topic) }}>
                          {r.topic}
                        </span>
                      )}
                      <span className={isMarkedForReview(r) ? 'review-stamp marked' : 'review-stamp due'}>
                        {label}
                      </span>
                    </div>
                    {path && <span className="meta">{path}</span>}
                  </div>
                  <Link
                    to={`/categories/${r.categoryId}`}
                    className="btn btn-ghost btn-sm icon-btn revision-open-link"
                    aria-label={`Open "${r.title}" in folder`}
                  >
                    <FolderOpen size={14} /> Open
                  </Link>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {loading ? (
        <p className="loading-text">Loading...</p>
      ) : days.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true">
            <ListTodo size={26} strokeWidth={1.8} />
          </span>
          <span className="empty-state-title">Nothing planned</span>
          <span>No tasks yet — schedule your next study milestone above.</span>
        </div>
      ) : (
        days.map((day, i) => (
          <section key={day} className="day-section" style={{ '--i': i }}>
            <p className="day-heading">
              {formatDay(day)}
              {day === today && <span className="today-pill">Today</span>}
            </p>
            <div className="task-list">
              {grouped[day].map((t) => (
                <div key={t.id} className="task-row">
                  <input
                    type="checkbox"
                    aria-label={`Mark "${t.title}" done`}
                    checked={t.completed}
                    onChange={() => handleToggle(t.id)}
                  />
                  <span className={t.completed ? 'task-title done' : 'task-title'}>
                    {t.title}
                  </span>
                  <button
                    className="btn btn-ghost btn-sm"
                    aria-label={`Delete "${t.title}"`}
                    onClick={() => handleDelete(t.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        ))
      )}
    </Shell>
  );
}
