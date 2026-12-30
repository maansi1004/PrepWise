import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FolderOpen, PartyPopper } from 'lucide-react';
import api from '../api/axios';
import Shell from '../components/Shell';
import ResourceBody from '../components/ResourceBody';
import { errorMessage } from '../lib/format';
import { highlightFor } from '../lib/theme';

const RATINGS = [
  { key: 'again', label: 'Again', cls: 'rate-again' },
  { key: 'hard', label: 'Hard', cls: 'rate-hard' },
  { key: 'good', label: 'Good', cls: 'rate-good' },
  { key: 'easy', label: 'Easy', cls: 'rate-easy' },
];

export default function RevisionPage() {
  const [queue, setQueue] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [reviewed, setReviewed] = useState(0);
  const initial = useRef(0);

  useEffect(() => {
    api.get('/revision')
      .then((res) => {
        setQueue(res.data);
        initial.current = res.data.length;
      })
      .catch((err) => setError(errorMessage(err, 'Could not load your revision queue')))
      .finally(() => setLoading(false));
  }, []);

  const handleRate = async (resource, rating) => {
    setBusyId(resource.id);
    setError('');
    try {
      await api.post(`/categories/${resource.categoryId}/resources/${resource.id}/rate`, { rating });
      setQueue((q) => q.filter((r) => r.id !== resource.id)); // scheduled for its next review interval
      setReviewed((n) => n + 1);
    } catch (err) {
      setError(errorMessage(err, 'Could not save your rating'));
    } finally {
      setBusyId(null);
    }
  };

  const total = initial.current || 0;
  const pct = total ? Math.round((reviewed / total) * 100) : 0;

  return (
    <Shell backTo="/dashboard" backLabel="Subjects" folio="Spaced Repetition · Deck">
      <header className="page-header">
        <h1 className="page-title">Needs Revision</h1>
        <p className="page-subtitle">
          {loading
            ? 'Loading...'
            : `${queue.length} resource${queue.length !== 1 ? 's' : ''} due. Rate how well you recalled each card — the SM-2 scheduler adapts when you see it next.`}
        </p>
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
              ? 'Great work — every due card in this session has been scheduled forward.'
              : 'Nothing due for revision right now. Your recall queue is spotless.'}
          </span>
        </div>
      ) : (
        <div className="resource-list">
          {queue.map((r, i) => (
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
              </div>

              <ResourceBody r={r} />

              <p className="prompt-label">How well did you know this?</p>
              <div className="action-row" style={{ marginTop: 0, borderTop: 0, paddingTop: 0 }}>
                {RATINGS.map(({ key, label, cls }) => (
                  <button
                    key={key}
                    className={`btn btn-sm ${cls}`}
                    disabled={busyId === r.id}
                    onClick={() => handleRate(r, key)}
                  >
                    {label}
                  </button>
                ))}
                <Link to={`/categories/${r.categoryId}`} className="btn btn-ghost btn-sm icon-btn">
                  <FolderOpen size={13} /> Open category
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}
