import { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Plus, Trash2, ListTodo, Flame, RefreshCw, FolderOpen, Target,
  ChevronLeft, ChevronRight, Pencil, X, Bell, BellRing, Clock,
} from 'lucide-react';
import api from '../api/axios';
import Shell from '../components/Shell';
import { useAuth } from '../context/AuthContext';
import {
  errorMessage,
  todayLocalISO,
  formatDay,
  isMarkedOrDue,
  isMarkedForReview,
  reviewLabel,
  startOfWeekISO,
  shiftDaysISO,
  buildWeekDays,
  formatWeekRange,
} from '../lib/format';
import { syncRevisionQueue, syncResourceRating } from '../lib/revisionStore';
import {
  syncReminders,
  upsertReminder,
  removeReminder,
  isValidReminderRow,
  toDateTimeLocalValue,
  formatReminderDateTime,
  formatReminderRelative,
} from '../lib/reminderStore';
import { highlightFor } from '../lib/theme';

const REMINDER_OFFSETS = [
  { label: '+1 hr', minutes: 60 },
  { label: '+3 hrs', minutes: 180 },
  { label: '+6 hrs', minutes: 360 },
  { label: '+1 day', minutes: 1440 },
  { label: '+3 days', minutes: 4320 },
];

export default function TasksPage() {
  const { user } = useAuth();
  const userKey = user?.id || user?.email || 'guest';
  const [searchParams, setSearchParams] = useSearchParams();
  const initialView = ['goals', 'reminders'].includes(searchParams.get('view'))
    ? searchParams.get('view')
    : 'todos';
  const [view, setView] = useState(initialView);

  const today = todayLocalISO();
  const currentWeekStart = useMemo(() => startOfWeekISO(today), [today]);

  const [tasks, setTasks] = useState([]);
  const [revisionItems, setRevisionItems] = useState([]);
  const [completingId, setCompletingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(today);

  // Timed Reminders state
  const [reminders, setReminders] = useState([]);
  const [reminderText, setReminderText] = useState('');
  const [remindAtInput, setRemindAtInput] = useState(() =>
    toDateTimeLocalValue(new Date(Date.now() + 60 * 60000)),
  );
  const [notifPerm, setNotifPerm] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported',
  );

  // Weekly Planner & Weekly Goals state
  const [weekStart, setWeekStart] = useState(currentWeekStart);
  const [weeklyGoals, setWeeklyGoals] = useState([]);
  const [goalTitle, setGoalTitle] = useState('');
  const [editingGoalId, setEditingGoalId] = useState(null);
  const [editingGoalText, setEditingGoalText] = useState('');
  const [selectedDay, setSelectedDay] = useState('');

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

    Promise.resolve()
      .then(() => api.get('/reminders'))
      .then((res) => {
        if (!alive || !Array.isArray(res?.data)) return;
        const valid = res.data.filter(isValidReminderRow);
        setReminders(valid);
        syncReminders(valid, userKey);
      })
      .catch(() => {});

    const onReminderUpdated = (e) => {
      const item = e.detail;
      if (!isValidReminderRow(item)) return;
      setReminders((prev) => prev.map((x) => (x.id === item.id ? item : x)));
    };
    window.addEventListener('prepall:reminder-updated', onReminderUpdated);

    return () => {
      alive = false;
      window.removeEventListener('prepall:reminder-updated', onReminderUpdated);
    };
  }, [userKey]);

  useEffect(() => {
    let alive = true;
    Promise.resolve()
      .then(() => api.get(`/tasks/weekly-goals?weekStart=${weekStart}`))
      .then((res) => {
        if (!alive || !Array.isArray(res?.data)) return;
        setWeeklyGoals(res.data.filter((g) => g && typeof g.weekStart === 'string'));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [weekStart]);

  const switchView = (nextView) => {
    setView(nextView);
    setError('');
    const next = new URLSearchParams(searchParams);
    if (nextView === 'todos') next.delete('view');
    else next.set('view', nextView);
    setSearchParams(next, { replace: true });
  };

  // ---------------- Weekly Goals Handlers

  const handleAddGoal = async (e) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    try {
      const res = await api.post('/tasks/weekly-goals', {
        title: goalTitle.trim(),
        weekStart,
      });
      setWeeklyGoals((prev) => [...prev, res.data]);
      setGoalTitle('');
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'Could not add weekly goal'));
    }
  };

  const handleToggleGoal = async (id) => {
    try {
      const res = await api.patch(`/tasks/weekly-goals/${id}/toggle`);
      setWeeklyGoals((prev) => prev.map((g) => (g.id === id ? res.data : g)));
    } catch (err) {
      setError(errorMessage(err, 'Could not update weekly goal'));
    }
  };

  const handleSaveGoalEdit = async (id) => {
    if (!editingGoalText.trim()) return;
    try {
      const res = await api.patch(`/tasks/weekly-goals/${id}`, { title: editingGoalText.trim() });
      setWeeklyGoals((prev) => prev.map((g) => (g.id === id ? res.data : g)));
      setEditingGoalId(null);
      setEditingGoalText('');
    } catch (err) {
      setError(errorMessage(err, 'Could not rename weekly goal'));
    }
  };

  const handleDeleteGoal = async (id) => {
    try {
      await api.delete(`/tasks/weekly-goals/${id}`);
      setWeeklyGoals((prev) => prev.filter((g) => g.id !== id));
    } catch (err) {
      setError(errorMessage(err, 'Could not delete weekly goal'));
    }
  };

  const changeWeek = (deltaDays) => {
    setWeekStart((ws) => shiftDaysISO(ws, deltaDays));
    setEditingGoalId(null);
  };

  const handlePickWeekDay = (dayIso) => {
    setDate(dayIso);
    setSelectedDay((cur) => (cur === dayIso ? '' : dayIso));
  };

  // ---------------- Timed Reminders Handlers

  const applyReminderOffset = (minutes) => {
    setRemindAtInput(toDateTimeLocalValue(new Date(Date.now() + minutes * 60000)));
  };

  const handleEnableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm = await window.Notification.requestPermission();
      setNotifPerm(perm);
    } catch {
      // Ignore browser permission dialog errors.
    }
  };

  const handleCreateReminder = async (e) => {
    e.preventDefault();
    if (!reminderText.trim()) return;
    const parsed = new Date(remindAtInput);
    if (Number.isNaN(parsed.getTime())) {
      setError('Pick a valid date and time for your reminder');
      return;
    }
    try {
      const res = await api.post('/reminders', {
        title: reminderText.trim(),
        remindAt: parsed.toISOString(),
      });
      setReminders((prev) =>
        [...prev, res.data].sort(
          (a, b) => Number(a.completed) - Number(b.completed) || new Date(a.remindAt) - new Date(b.remindAt),
        ),
      );
      upsertReminder(res.data, userKey);
      setReminderText('');
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'Could not set reminder'));
    }
  };

  const handleToggleReminder = async (r) => {
    try {
      const res = await api.patch(`/reminders/${r.id}/complete`, { completed: !r.completed });
      setReminders((prev) => prev.map((x) => (x.id === r.id ? res.data : x)));
      upsertReminder(res.data, userKey);
    } catch (err) {
      setError(errorMessage(err, 'Could not update reminder'));
    }
  };

  const handleSnoozeReminderRow = async (r, minutes = 60) => {
    try {
      const res = await api.patch(`/reminders/${r.id}/snooze`, { minutes });
      setReminders((prev) => prev.map((x) => (x.id === r.id ? res.data : x)));
      upsertReminder(res.data, userKey);
    } catch (err) {
      setError(errorMessage(err, 'Could not snooze reminder'));
    }
  };

  const handleDeleteReminder = async (id) => {
    try {
      await api.delete(`/reminders/${id}`);
      setReminders((prev) => prev.filter((x) => x.id !== id));
      removeReminder(id);
    } catch (err) {
      setError(errorMessage(err, 'Could not delete reminder'));
    }
  };

  // ---------------- Daily Tasks & Revision Handlers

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
  const allDays = Object.keys(grouped).sort();
  const visibleDays = selectedDay ? allDays.filter((d) => d === selectedDay) : allDays;

  const weekDays = useMemo(() => buildWeekDays(weekStart), [weekStart]);
  const goalsDone = weeklyGoals.filter((g) => g.completed).length;
  const goalsPct = weeklyGoals.length ? Math.round((goalsDone / weeklyGoals.length) * 100) : 0;
  const activeRemindersCount = reminders.filter((r) => !r.completed).length;

  const doneCount = tasks.filter((t) => t.completed).length;
  const pct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;

  return (
    <Shell backTo="/dashboard" backLabel="Spaces" folio="Planner · Tasks & Reminders">
      <header className="page-header">
        <h1 className="page-title">Tasks</h1>
        <p className="page-subtitle">
          {tasks.length ? `${doneCount} of ${tasks.length} done` : 'Plan your prep day by day.'}
        </p>
      </header>

      <div className="prep-controls">
        <div className="segmented" role="tablist" aria-label="Planner section">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'todos'}
            className={view === 'todos' ? 'active' : ''}
            onClick={() => switchView('todos')}
          >
            <ListTodo size={15} /> Daily To-Dos
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'goals'}
            className={view === 'goals' ? 'active' : ''}
            onClick={() => switchView('goals')}
          >
            <Target size={15} /> Weekly Goals
            {weeklyGoals.length > 0 && (
              <span className="tab-count-pill">{goalsDone}/{weeklyGoals.length}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'reminders'}
            className={view === 'reminders' ? 'active' : ''}
            onClick={() => switchView('reminders')}
          >
            <BellRing size={15} /> Reminders
            {activeRemindersCount > 0 && (
              <span className="tab-due-dot">{activeRemindersCount}</span>
            )}
          </button>
        </div>
      </div>

      {error && <div className="alert" role="alert">{error}</div>}

      {/* ===================================================================
          TAB 1: DAILY TO-DOS & MARKED FOR REVISION (DEFAULT, CLEAN & FOCUSED)
         =================================================================== */}
      {view === 'todos' && (
        <>
          {tasks.length > 0 && (
            <div className="progress-wrap" aria-hidden="true">
              <div className="progress">
                <div className="progress-fill" style={{ width: `${pct}%` }} />
              </div>
              <span className="progress-label">{pct}% complete</span>
            </div>
          )}

          {/* Compact 7-day date strip */}
          <div className="compact-week-bar">
            <div className="compact-week-head">
              <span className="meta">
                <strong>{formatWeekRange(weekStart)}</strong>
              </span>
              <div className="weekly-nav-btns">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label="Previous week"
                  onClick={() => changeWeek(-7)}
                >
                  <ChevronLeft size={14} />
                </button>
                {weekStart !== currentWeekStart && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setWeekStart(currentWeekStart)}
                  >
                    Today
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label="Next week"
                  onClick={() => changeWeek(7)}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
            <div className="week-strip compact" role="group" aria-label="7-day week overview">
              {weekDays.map((d) => {
                const dayTasks = grouped[d.iso] || [];
                const dayDone = dayTasks.filter((t) => t.completed).length;
                const isToday = d.iso === today;
                const isSelected = selectedDay === d.iso;
                return (
                  <button
                    key={d.iso}
                    type="button"
                    className={`week-day-tile${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => handlePickWeekDay(d.iso)}
                  >
                    <span className="week-day-name">{d.shortDay}</span>
                    <span className="week-day-num">{d.dayNum}</span>
                    <span className="week-day-count">
                      {dayTasks.length > 0 ? `${dayDone}/${dayTasks.length}` : '·'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleCreate} className="form-card task-form">
            <input
              className="input"
              placeholder="Add a daily to-do (tip: click any day above to pick its date)..."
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

          {selectedDay && (
            <div className="day-filter-banner">
              <span>Filtering daily to-dos for <strong>{formatDay(selectedDay)}</strong></span>
              <button
                type="button"
                className="btn btn-ghost btn-sm icon-btn"
                onClick={() => setSelectedDay('')}
              >
                <X size={13} /> Show all days
              </button>
            </div>
          )}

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
          ) : allDays.length === 0 ? (
            <div className="empty-state">
              <span className="empty-state-icon" aria-hidden="true">
                <ListTodo size={26} strokeWidth={1.8} />
              </span>
              <span className="empty-state-title">Nothing planned</span>
              <span>No tasks yet — schedule your next study milestone above.</span>
            </div>
          ) : visibleDays.length === 0 ? (
            <div className="empty-state">
              <span className="empty-state-icon" aria-hidden="true">
                <ListTodo size={26} strokeWidth={1.8} />
              </span>
              <span className="empty-state-title">Nothing scheduled on {formatDay(selectedDay)}</span>
              <span>Use the Add Task bar above to drop a task onto this day, or click Show all days.</span>
            </div>
          ) : (
            visibleDays.map((day, i) => (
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
        </>
      )}

      {/* ===================================================================
          TAB 2: WEEKLY GOALS FOCUS BOARD
         =================================================================== */}
      {view === 'goals' && (
        <section className="weekly-planner-card" aria-label="Weekly Planner">
          <div className="weekly-planner-top">
            <div className="weekly-planner-title-wrap">
              <div className="weekly-planner-heading">
                <Target size={20} />
                <span>Weekly Goals</span>
              </div>
              <span className="weekly-range-badge">
                Week of {formatWeekRange(weekStart)}
              </span>
              {weekStart === currentWeekStart && <span className="today-pill">This Week</span>}
            </div>

            <div className="weekly-nav-btns">
              <button
                type="button"
                className="btn btn-ghost btn-sm icon-btn"
                aria-label="Previous week"
                onClick={() => changeWeek(-7)}
              >
                <ChevronLeft size={14} /> Prev
              </button>
              {weekStart !== currentWeekStart && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setWeekStart(currentWeekStart)}
                >
                  This Week
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm icon-btn"
                aria-label="Next week"
                onClick={() => changeWeek(7)}
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          </div>

          {weeklyGoals.length > 0 && (
            <div className="weekly-goals-progress" aria-label="Weekly goals progress">
              <div className="weekly-goals-bar">
                <div className="weekly-goals-fill" style={{ width: `${goalsPct}%` }} />
              </div>
              <span className="meta">
                {goalsDone} / {weeklyGoals.length} weekly goal{weeklyGoals.length === 1 ? '' : 's'} achieved
              </span>
            </div>
          )}

          <form onSubmit={handleAddGoal} className="weekly-goal-form">
            <input
              className="input"
              placeholder="Write a focus goal for this week (e.g. Ship side-project MVP, finish system design module)..."
              aria-label="Weekly goal"
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
            />
            <button className="btn btn-primary btn-sm icon-btn" type="submit">
              <Plus size={15} /> Add Goal
            </button>
          </form>

          {weeklyGoals.length === 0 ? (
            <p className="weekly-empty-hint">
              No goals set for this week yet — write 1–3 clear outcomes above to anchor your week.
            </p>
          ) : (
            <div className="task-list weekly-goal-list">
              {weeklyGoals.map((g) => (
                <div key={g.id} className="task-row weekly-goal-row">
                  <input
                    type="checkbox"
                    aria-label={`Mark weekly goal "${g.title}" done`}
                    checked={Boolean(g.completed)}
                    onChange={() => handleToggleGoal(g.id)}
                  />
                  {editingGoalId === g.id ? (
                    <div className="weekly-goal-edit">
                      <input
                        className="input"
                        aria-label="Edit weekly goal"
                        value={editingGoalText}
                        onChange={(e) => setEditingGoalText(e.target.value)}
                        autoFocus
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleSaveGoalEdit(g.id)}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setEditingGoalId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className={g.completed ? 'task-title done' : 'task-title'}>
                        {g.title}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label={`Edit weekly goal "${g.title}"`}
                        onClick={() => {
                          setEditingGoalId(g.id);
                          setEditingGoalText(g.title);
                        }}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label={`Delete weekly goal "${g.title}"`}
                        onClick={() => handleDeleteGoal(g.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================
          TAB 3: TIMED REMINDERS (POPS GLOBAL ALERT AT SCHEDULED TIME)
         =================================================================== */}
      {view === 'reminders' && (
        <section className="reminders-card" aria-label="Timed Reminders">
          <div className="reminders-top">
            <div className="reminders-heading-wrap">
              <div className="weekly-planner-heading">
                <BellRing size={20} />
                <span>Timed Reminders</span>
              </div>
              {activeRemindersCount > 0 && (
                <span className="section-count">{activeRemindersCount} active</span>
              )}
            </div>

            {notifPerm === 'default' && (
              <button
                type="button"
                className="btn btn-ghost btn-sm icon-btn"
                onClick={handleEnableBrowserAlerts}
              >
                <Bell size={13} /> Enable Desktop Alerts
              </button>
            )}
          </div>

          <p className="reminders-subtitle">
            Schedule anything you want to be reminded of in a few hours or days — PrepAll pops an alert right on your screen when the time arrives.
          </p>

          <form onSubmit={handleCreateReminder} className="reminder-form">
            <input
              className="input"
              placeholder="Remind me to... (e.g. Submit OA, revise graphs in 3 hrs, follow up tomorrow)"
              aria-label="Reminder text"
              value={reminderText}
              onChange={(e) => setReminderText(e.target.value)}
            />
            <input
              className="input"
              type="datetime-local"
              aria-label="Reminder date and time"
              value={remindAtInput}
              onChange={(e) => setRemindAtInput(e.target.value)}
            />
            <button className="btn btn-primary btn-sm icon-btn" type="submit">
              <Bell size={14} /> Set Reminder
            </button>
          </form>

          <div className="reminder-quick-chips" role="group" aria-label="Quick reminder time offsets">
            <span className="meta">Quick set:</span>
            {REMINDER_OFFSETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className="preset-chip"
                onClick={() => applyReminderOffset(preset.minutes)}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {reminders.length === 0 ? (
            <p className="weekly-empty-hint" style={{ marginTop: 12 }}>
              No active reminders — pick a quick offset above (+1 hr, +3 hrs, +1 day) to schedule one.
            </p>
          ) : (
            <div className="task-list reminders-list">
              {reminders.map((r) => {
                const rel = formatReminderRelative(r.remindAt);
                const isDue = !r.completed && rel === 'Due now';
                return (
                  <div key={r.id} className="task-row reminder-row">
                    <input
                      type="checkbox"
                      aria-label={`Complete reminder "${r.title}"`}
                      checked={Boolean(r.completed)}
                      onChange={() => handleToggleReminder(r)}
                    />
                    <div className="reminder-row-main">
                      <span className={r.completed ? 'task-title done' : 'task-title'}>
                        {r.title}
                      </span>
                      <span className="meta reminder-row-time">
                        <Clock size={11} /> {formatReminderDateTime(r.remindAt)}
                      </span>
                    </div>
                    {!r.completed && (
                      <span className={isDue ? 'review-stamp due' : 'review-stamp to-read'}>
                        {rel}
                      </span>
                    )}
                    {!r.completed && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label={`Snooze reminder "${r.title}" 1 hour`}
                        onClick={() => handleSnoozeReminderRow(r, 60)}
                      >
                        +1h
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Delete reminder "${r.title}"`}
                      onClick={() => handleDeleteReminder(r.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </Shell>
  );
}
