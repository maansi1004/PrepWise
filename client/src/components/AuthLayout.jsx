import { FolderOpen, RefreshCw, Sparkles, Search } from 'lucide-react';
import { noteColor, tilt } from '../lib/theme';

const NOTES = [
  [FolderOpen, 'Structured by subject, folder & index card'],
  [RefreshCw, 'Adaptive SM-2 spaced repetition queue'],
  [Sparkles, 'Instant AI summaries & topic tags on PDFs'],
  [Search, 'Fast keyword & semantic meaning search'],
];

// Shared frame for Login & Register: hardcover notebook cover on left, taped ivory sheet on right.
export default function AuthLayout({ children, folio = 'Member Access' }) {
  return (
    <div className="auth-page">
      <div className="auth-layout">
        <section className="auth-cover" aria-hidden="true">
          <div className="auth-cover-label">
            <span className="auth-cover-name">PrepAll</span>
            <span className="auth-cover-sub">interview study notebook</span>
          </div>
          <p className="auth-cover-text">
            One calm, tactile workspace for your technical interview prep — organized by subject, searchable by meaning, and kept fresh on an adaptive revision schedule.
          </p>
          <div className="auth-notes">
            {NOTES.map(([Icon, text], i) => (
              <div
                key={text}
                className="auth-note"
                style={{ '--note': noteColor(i), '--tilt': tilt(i), '--i': i }}
              >
                <Icon size={17} />
                {text}
              </div>
            ))}
          </div>
        </section>
        <div className="auth-card">
          <span className="auth-folio">PrepAll · {folio}</span>
          {children}
        </div>
      </div>
    </div>
  );
}
