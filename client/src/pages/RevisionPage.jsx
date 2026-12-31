import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FolderOpen, PartyPopper, Flame, ListTodo, BookMarked, Eye, EyeOff } from 'lucide-react';
import api from '../api/axios';
import Shell from '../components/Shell';
import ResourceBody from '../components/ResourceBody';
import { errorMessage, isMarkedForReview, isMarkedOrDue, reviewLabel } from '../lib/format';
import { syncRevisionQueue, syncResourceRating } from '../lib/revisionStore';
import { highlightFor } from '../lib/theme';

const RATINGS = [
  { key: 'again', label: 'Again', cls: 'rate-again' },
  { key: 'hard', label: 'Hard', cls: 'rate-hard' },
  { key: 'good', label: 'Good', cls: 'rate-good' },
  { key: 'easy', label: 'Easy', cls: 'rate-easy' },
];

export default function RevisionPage() {
  const [queue, setQueue] = useState([]);
  const [markedCount, setMarkedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [reviewed, setReviewed] = useState(0);
  const [flipMode, setFlipMode] = useState(false);
  const [revealedIds, setRevealedIds] = useState({});
  const initial = useRef(0);

  useEffect(() => {
    api.get('/revision')
      .then((res) => {
        const items = Array.isArray(res.data) ? res.data : [];
        // Show cards explicitly marked Hard / Again or overdue first, then brand-new cards.
        const prioritized = [
          ...items.filter((r) => isMarkedOrDue(r)),
          ...items.filter((r) => !isMarkedOrDue(r)),
        ];
        setQueue(prioritized);
        setMarkedCount(items.filter((r) => isMarkedOrDue(r)).length);
        syncRevisionQueue(items);
        initial.current = items.length;
      })
      .catch((err) => setError(errorMessage(err, 'Could not load your revision queue')))
      .finally(() => setLoading(false));
  }, []);

  const handleRate = async (resource, rating) => {
    setBusyId(resource.id);
    setError('');
    try {
      const res = await api.post(`/categories/${resource.categoryId}/resources/${resource.id}/rate`, { rating });
      const isFlagged = rating === 'hard' || rating === 'again';
      const updated = res?.data?.nextReviewDate
        ? res.data
        : {
            ...resource,
            dateRevised: new Date().toISOString(),
            intervalDays: isFlagged ? 0 : 1,
            nextReviewDate: isFlagged
              ? new Date().toISOString()
              : new Date(Date.now() + 86400000).toISOString(),
          };
      const wasMarked = isMarkedOrDue(resource);
      const nowMarked = isMarkedOrDue(updated);
      setMarkedCount((c) => Math.max(0, c + (nowMarked ? 1 : 0) - (wasMarked ? 1 : 0)));
      syncResourceRating(updated);
      setQueue((q) => q.filter((r) => r.id !== resource.id));
      setReviewed((n) => n + 1);
    } catch (err) {
      setError(errorMessage(err, 'Could not save your rating'));
    } finally {
      setBusyId(null);
    }
  };

  const handleMoveOutOfRevise = async (resource, nextStatus) => {
    setBusyId(resource.id);
    setError('');
    try {
      await api.post(`/resources/${resource.id}/status`, { status: nextStatus });
      const wasMarked = isMarkedOrDue(resource);
      if (wasMarked) setMarkedCount((c) => Math.max(0, c - 1));
      syncResourceRating({ ...resource, status: nextStatus });
      setQueue((q) => q.filter((r) => r.id !== resource.id));
    } catch (err) {
      setError(errorMessage(err, 'Could not update card mode'));
    } finally {
      setBusyId(null);
    }
  };

  // Keyboard active-recall shortcuts: Space reveals top card in Flip Mode, 1-4 rates recall.
  useEffect(() => {
    const topCard = queue[0];
    if (!topCard) return undefined;

    const onKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) {
        return;
      }

      const isTopRevealed = !flipMode || Boolean(revealedIds[topCard.id]);
      if (e.code === 'Space' && flipMode && !isTopRevealed) {
        e.preventDefault();
        setRevealedIds((prev) => ({ ...prev, [topCard.id]: true }));
        return;
      }

      if (['1', '2', '3', '4'].includes(e.key) && isTopRevealed && !busyId) {
        e.preventDefault();
        const chosen = RATINGS[Number(e.key) - 1];
        if (chosen) handleRate(topCard, chosen.key);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [queue, flipMode, revealedIds, busyId]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = initial.current || 0;
  const pct = total ? Math.round((reviewed / total) * 100) : 0;

  return (
    <Shell backTo="/dashboard" backLabel="Subjects" folio="Spaced Repetition · Deck">
      <header className="page-header">
        <h1 className="page-title">Needs Revision</h1>
        <p className="page-subtitle">
          {loading
            ? 'Loading...'
            : `${queue.length} resource${queue.length !== 1 ? 's' : ''} due. Rate how well you recalled each card — Hard or Again keeps it marked for revision and in your Tasks list.`}
        </p>
        {!loading && (
          <div className="revision-status-bar">
            <span className={`marked-filter-chip${markedCount > 0 ? ' has-marked' : ''}`}>
              <Flame size={13} />
              <span>{markedCount} marked for review</span>
            </span>
            {queue.length > 0 && (
              <button
                type="button"
                className={`marked-filter-chip${flipMode ? ' active' : ''}`}
                aria-pressed={flipMode}
                onClick={() => {
                  setFlipMode((v) => !v);
                  setRevealedIds({});
                }}
              >
                {flipMode ? <Eye size={13} /> : <EyeOff size={13} />}
                <span>{flipMode ? 'Active Recall ON (Space / 1–4)' : 'Active Recall (Flip Cards)'}</span>
              </button>
            )}
            {markedCount > 0 && (
              <Link to="/tasks" className="btn btn-ghost btn-sm icon-btn">
                <ListTodo size={13} /> View in To-Do list
              </Link>
            )}
          </div>
        )}
      </header>

      {!loading && total > 0 && (
        <div className="flash-progress" aria-hidden="true">
          <div className="flash-progress-bar">
            <div className="flash-progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <span className="progress-label">
            {reviewed} / {total} reviewed this session ({pct}%)
          </span>
        </div>
      )}

      {error && <div className="alert" role="alert">{error}</div>}

      {!loading && queue.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true">
            {reviewed ? <PartyPopper size={26} strokeWidth={1.8} /> : <CheckCircle2 size={26} strokeWidth={1.8} />}
          </span>
          <span className="empty-state-title">All caught up</span>
          <span>
            {reviewed
              ? markedCount > 0
                ? `Session pass complete — ${markedCount} card${markedCount === 1 ? ' remains' : 's remain'} marked for revision in your To-Do list.`
                : 'Great work — every due card in this session has been scheduled forward.'
              : 'Nothing due for revision right now. Your recall queue is spotless.'}
          </span>
          {markedCount > 0 && (
            <Link to="/tasks" className="btn btn-ghost btn-sm icon-btn" style={{ marginTop: 10 }}>
              <ListTodo size={14} /> Open Marked for Revision in Tasks
            </Link>
          )}
        </div>
      ) : (
        <div className="resource-list">
          {queue.map((r, i) => {
            const flagged = isMarkedOrDue(r);
            return (
              <div
                key={r.id}
                className={r.fileName ? 'resource-card flashcard has-file' : 'resource-card flashcard'}
                style={{ '--i': i }}
              >
                <div className="flash-card-top">
                  <span className="meta flash-path">
                    {r.category.subject.name} &rarr; {r.category.name}
                  </span>
                  <span className="flash-num">Card #{i + 1}</span>
                </div>

                <div className="resource-card-header">
                  <span className="resource-title">{r.title}</span>
                  {r.topic && (
                    <span className="badge" style={{ '--hl': highlightFor(r.topic) }}>
                      {r.topic}
                    </span>
                  )}
                  {flagged && (
                    <span className={isMarkedForReview(r) ? 'review-stamp marked' : 'review-stamp due'}>
                      {reviewLabel(r)}
                    </span>
                  )}
                </div>

                {flipMode && !revealedIds[r.id] ? (
                  <div className="flip-hidden-box">
                    <p className="meta" style={{ margin: '0 0 10px' }}>
                      Think through your answer out loud before flipping the card.
                    </p>
                    <div className="action-row" style={{ marginTop: 0, borderTop: 0, paddingTop: 0 }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm icon-btn"
                        onClick={() => setRevealedIds((prev) => ({ ...prev, [r.id]: true }))}
                      >
                        <Eye size={13} /> Reveal Answer {i === 0 ? '(Space)' : ''}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm icon-btn"
                        disabled={busyId === r.id}
                        onClick={() => handleMoveOutOfRevise(r, 'reference')}
                      >
                        <BookMarked size={13} /> Keep as Reference
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <ResourceBody r={r} />

                    <p className="prompt-label">How well did you know this?</p>
                    <div className="action-row" style={{ marginTop: 0, borderTop: 0, paddingTop: 0 }}>
                      {RATINGS.map(({ key, label, cls }, idx) => (
                        <button
                          key={key}
                          className={`btn btn-sm ${cls}`}
                          disabled={busyId === r.id}
                          aria-keyshortcuts={String(idx + 1)}
                          onClick={() => handleRate(r, key)}
                        >
                          {label}
                          {flipMode && i === 0 && (
                            <kbd className="rate-kbd" aria-hidden="true">{idx + 1}</kbd>
                          )}
                        </button>
                      ))}
                      <Link to={`/categories/${r.categoryId}`} className="btn btn-ghost btn-sm icon-btn">
                        <FolderOpen size={13} /> Open category
                      </Link>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm icon-btn"
                        disabled={busyId === r.id}
                        onClick={() => handleMoveOutOfRevise(r, 'reference')}
                      >
                        <BookMarked size={13} /> Keep as Reference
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
