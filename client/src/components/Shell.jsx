import { useState, useEffect } from 'react';
import { Link, NavLink } from 'react-router-dom';
import {
  LogOut, RefreshCw, ListTodo, NotebookPen, LayoutDashboard, Lightbulb, ArrowLeft, Brain, Code2,
  Zap, Layers, StickyNote, Timer,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useMarkedReviewCount } from '../lib/revisionStore';
import { getDailyQuote } from '../lib/quotes';
import QuickCaptureModal from './QuickCaptureModal';
import ScratchpadDrawer from './ScratchpadDrawer';
import FocusTimerDrawer, { useFocusTimer, formatTimerClock } from './FocusTimer';
import ReminderPopup from './ReminderPopup';

export default function Shell({ children, backTo, backLabel, folio = 'Study Desk · Vol. I' }) {
  const { user, logout } = useAuth();
  const markedCount = useMarkedReviewCount();
  const [captureOpen, setCaptureOpen] = useState(false);
  const [scratchOpen, setScratchOpen] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const focusTimer = useFocusTimer();
  const initial = user?.email?.[0]?.toUpperCase() || '?';
  const quote = getDailyQuote();

  // Global Ctrl+K / Cmd+K shortcut opens Quick Capture from any page.
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCaptureOpen((v) => !v);
      } else if (e.key === 'Escape' && captureOpen) {
        setCaptureOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [captureOpen]);

  return (
    <div className="shell">
      <aside className="sidebar">
        <Link to="/dashboard" className="sidebar-brand">
          <span className="brand-logo"><NotebookPen size={21} /></span>
          <span className="brand-text">
            <span className="brand-name">PrepAll</span>
            <span className="brand-tag">knowledge &amp; study desk</span>
          </span>
        </Link>

        <button
          type="button"
          className="quick-capture-btn"
          onClick={() => setCaptureOpen(true)}
        >
          <Zap size={15} />
          <span>Quick Capture</span>
          <kbd className="quick-capture-kbd">Ctrl+K</kbd>
        </button>

        <span className="side-section-label">Library</span>
        <nav className="side-nav" aria-label="Main">
          <NavLink to="/dashboard" className="side-link">
            <LayoutDashboard size={17} />
            <span>Home &amp; Spaces</span>
          </NavLink>
          <NavLink to="/library" className="side-link">
            <Layers size={17} />
            <span>All Resources</span>
          </NavLink>

          <span className="side-section-label side-section-divider">Plan &amp; Practice</span>
          <NavLink to="/tasks" className="side-link">
            <ListTodo size={17} />
            <span>Tasks</span>
          </NavLink>
          <NavLink to="/revision" className="side-link">
            <RefreshCw size={17} />
            <span>Revise</span>
            {markedCount > 0 && <span className="side-badge">{markedCount}</span>}
          </NavLink>
          <NavLink to="/coding" className="side-link">
            <Code2 size={17} />
            <span>Coding</span>
          </NavLink>
          <NavLink to="/prep" className="side-link">
            <Brain size={17} />
            <span>Interview Prep</span>
          </NavLink>
        </nav>

        <div className="side-tip" aria-label="Daily motivational quote">
          <span className="side-tip-title"><Lightbulb size={13} /> Desk Note · Daily Quote</span>
          <blockquote className="side-quote-text">&ldquo;{quote.text}&rdquo;</blockquote>
          <span className="side-quote-author">&mdash; {quote.author}</span>
        </div>

        <div className="side-user">
          {user && (
            <div className="side-user-row">
              <span className="avatar" aria-hidden="true">{initial}</span>
              <span className="side-user-meta">
                <span className="side-user-role">Signed in</span>
                <span className="navbar-user">{user.email}</span>
              </span>
            </div>
          )}
          <button className="btn btn-ghost btn-sm icon-btn side-logout" onClick={logout}>
            <LogOut size={14} /> Logout
          </button>
        </div>
      </aside>

      <main className="shell-main">
        <div className="notebook">
          <span className="notebook-ribbon" aria-hidden="true" />
          <div className="notebook-folio">
            {backTo ? (
              <Link to={backTo} className="back-link">
                <ArrowLeft size={14} /> {backLabel}
              </Link>
            ) : (
              <span className="folio-stamp">PrepAll Resource &amp; Study Desk</span>
            )}
            <div className="folio-right">
              <button
                type="button"
                className={`focus-toggle-btn${timerOpen || focusTimer.running ? ' active' : ''}`}
                aria-expanded={timerOpen}
                aria-label="Toggle Focus Timer"
                onClick={() => setTimerOpen((v) => !v)}
              >
                <Timer size={13} />
                <span>{formatTimerClock(focusTimer.remainingSec)}</span>
              </button>
              <button
                type="button"
                className={`scratch-toggle-btn${scratchOpen ? ' active' : ''}`}
                aria-expanded={scratchOpen}
                onClick={() => setScratchOpen((v) => !v)}
              >
                <StickyNote size={13} /> Scratchpad
              </button>
              <span className="folio-stamp">{folio}</span>
            </div>
          </div>
          <FocusTimerDrawer open={timerOpen} onClose={() => setTimerOpen(false)} />
          <ScratchpadDrawer
            open={scratchOpen}
            onClose={() => setScratchOpen(false)}
            userKey={user?.id || user?.email || 'guest'}
          />
          {children}
        </div>
      </main>

      <QuickCaptureModal open={captureOpen} onClose={() => setCaptureOpen(false)} />
      <ReminderPopup userKey={user?.id || user?.email || 'guest'} />
    </div>
  );
}
