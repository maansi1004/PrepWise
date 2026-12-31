import { Link, NavLink } from 'react-router-dom';
import {
  LogOut, RefreshCw, ListTodo, NotebookPen, LayoutDashboard, Lightbulb, ArrowLeft, Brain,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useMarkedReviewCount } from '../lib/revisionStore';

const TIPS = [
  'Rate your recall honestly — choosing "Hard" today prevents a blank stare in the interview.',
  'Short 20-minute daily reviews beat a single marathon cram session.',
  'Explain each concept out loud. If you can teach it clearly, you truly own it.',
  'Leave the topic blank when uploading a PDF to let AI auto-tag and summarize it.',
];

export default function Shell({ children, backTo, backLabel, folio = 'Study Desk · Vol. I' }) {
  const { user, logout } = useAuth();
  const markedCount = useMarkedReviewCount();
  const initial = user?.email?.[0]?.toUpperCase() || '?';
  const tip = TIPS[new Date().getDate() % TIPS.length];

  return (
    <div className="shell">
      <aside className="sidebar">
        <Link to="/dashboard" className="sidebar-brand">
          <span className="brand-logo"><NotebookPen size={21} /></span>
          <span className="brand-text">
            <span className="brand-name">PrepAll</span>
            <span className="brand-tag">interview notebook</span>
          </span>
        </Link>

        <span className="side-section-label">Workspace</span>
        <nav className="side-nav" aria-label="Main">
          <NavLink to="/dashboard" className="side-link">
            <LayoutDashboard size={17} />
            <span>Notebook</span>
          </NavLink>
          <NavLink to="/revision" className="side-link">
            <RefreshCw size={17} />
            <span>Revise</span>
            {markedCount > 0 && <span className="side-badge">{markedCount}</span>}
          </NavLink>
          <NavLink to="/prep" className="side-link">
            <Brain size={17} />
            <span>Interview Prep</span>
          </NavLink>
          <NavLink to="/tasks" className="side-link">
            <ListTodo size={17} />
            <span>Tasks</span>
          </NavLink>
        </nav>

        <div className="side-tip">
          <span className="side-tip-title"><Lightbulb size={13} /> Desk Note</span>
          {tip}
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
              <span className="folio-stamp">PrepAll Field Notebook</span>
            )}
            <span className="folio-stamp">{folio}</span>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
