import { useState, useEffect } from 'react';
import { StickyNote, Zap, ListPlus, Trash2, X } from 'lucide-react';
import api from '../api/axios';
import { errorMessage, todayLocalISO } from '../lib/format';

export default function ScratchpadDrawer({ open, onClose, userKey = 'default' }) {
  const storageKey = `prepall_scratchpad_${userKey}`;
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(storageKey) || '';
    } catch {
      return '';
    }
  });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    try {
      setText(localStorage.getItem(storageKey) || '');
    } catch {
      // Ignore storage access errors in private browsing.
    }
  }, [storageKey]);

  const handleChange = (val) => {
    setText(val);
    setStatus('');
    try {
      localStorage.setItem(storageKey, val);
    } catch {
      // Ignore quota errors.
    }
  };

  if (!open) return null;

  const promoteToInbox = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const res = await api.post('/inbox/capture', { content: text.trim() });
      setStatus(`Saved "${res.data.title}" to Quick Inbox!`);
      window.dispatchEvent(new CustomEvent('prepall:captured', { detail: res.data }));
    } catch (err) {
      setError(errorMessage(err, 'Could not save scratchpad to Inbox'));
    } finally {
      setBusy(false);
    }
  };

  const promoteToTask = async () => {
    const firstLine = text
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*#>\s[\]xX]+/, '').trim())
      .find(Boolean);
    if (!firstLine || busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await api.post('/tasks', { title: firstLine.slice(0, 200), date: todayLocalISO() });
      setStatus(`Added "${firstLine.slice(0, 50)}" to Today's Tasks!`);
    } catch (err) {
      setError(errorMessage(err, 'Could not create task from scratchpad'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="scratchpad-drawer" aria-label="Desk Scratchpad">
      <div className="scratchpad-head">
        <div className="scratchpad-title">
          <StickyNote size={16} />
          <span>Quick Scratchpad</span>
          <span className="meta">autosaved locally</span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label="Close Scratchpad"
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>

      {error && <div className="alert" role="alert">{error}</div>}
      {status && <div className="auth-notice" role="status">{status}</div>}

      <textarea
        className="textarea scratchpad-textarea"
        aria-label="Scratchpad notes"
        placeholder="Jot rough thoughts, terminal commands, temporary links, or meeting notes here... Promote them to a permanent card or task anytime."
        value={text}
        onChange={(e) => handleChange(e.target.value)}
      />

      <div className="scratchpad-actions">
        <button
          type="button"
          className="btn btn-primary btn-sm icon-btn"
          disabled={!text.trim() || busy}
          onClick={promoteToInbox}
        >
          <Zap size={13} /> Save to Quick Inbox
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm icon-btn"
          disabled={!text.trim() || busy}
          onClick={promoteToTask}
        >
          <ListPlus size={13} /> Add first line to Tasks
        </button>
        {text && (
          <button
            type="button"
            className="btn btn-ghost btn-sm icon-btn"
            onClick={() => handleChange('')}
          >
            <Trash2 size={13} /> Clear pad
          </button>
        )}
      </div>
    </section>
  );
}
