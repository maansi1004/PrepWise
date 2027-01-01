import { useState } from 'react';
import { BellRing, CheckCircle2, Clock, X } from 'lucide-react';
import api from '../api/axios';
import {
  useReminderStore,
  upsertReminder,
  dismissReminderPopup,
  formatReminderDateTime,
} from '../lib/reminderStore';

const SNOOZE_PRESETS = [
  [15, '+15m'],
  [60, '+1h'],
  [1440, '+1d'],
];

export default function ReminderPopup({ userKey }) {
  const { duePopups } = useReminderStore(userKey);
  const [busyId, setBusyId] = useState(null);

  if (!duePopups.length) return null;

  const handleMarkDone = async (r) => {
    setBusyId(r.id);
    try {
      const res = await api.patch(`/reminders/${r.id}/complete`, { completed: true });
      const updated = res.data?.id ? res.data : { ...r, completed: true };
      upsertReminder(updated, userKey);
      window.dispatchEvent(new CustomEvent('prepall:reminder-updated', { detail: updated }));
    } catch {
      dismissReminderPopup(r.id);
    } finally {
      setBusyId(null);
    }
  };

  const handleSnooze = async (r, minutes) => {
    setBusyId(r.id);
    try {
      const res = await api.patch(`/reminders/${r.id}/snooze`, { minutes });
      const fallbackIso = new Date(Date.now() + minutes * 60000).toISOString();
      const updated = res.data?.remindAt ? res.data : { ...r, remindAt: fallbackIso, completed: false };
      upsertReminder(updated, userKey);
      window.dispatchEvent(new CustomEvent('prepall:reminder-updated', { detail: updated }));
    } catch {
      dismissReminderPopup(r.id);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="reminder-toast-stack"
      role="alertdialog"
      aria-label="Reminder Alert"
    >
      {duePopups.slice(0, 3).map((r) => (
        <div key={r.id} className="reminder-toast-card">
          <div className="reminder-toast-head">
            <span className="reminder-toast-kicker">
              <BellRing size={15} className="bell-ring-icon" />
              <span>Reminder Due Now</span>
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label={`Dismiss reminder "${r.title}"`}
              onClick={() => dismissReminderPopup(r.id)}
            >
              <X size={13} />
            </button>
          </div>

          <p className="reminder-toast-title">{r.title}</p>
          <span className="meta reminder-toast-time">
            <Clock size={11} /> Scheduled for {formatReminderDateTime(r.remindAt)}
          </span>

          <div className="reminder-toast-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm icon-btn"
              disabled={busyId === r.id}
              onClick={() => handleMarkDone(r)}
            >
              <CheckCircle2 size={13} /> Done
            </button>
            {SNOOZE_PRESETS.map(([mins, label]) => (
              <button
                key={mins}
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busyId === r.id}
                onClick={() => handleSnooze(r, mins)}
              >
                Snooze {label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
