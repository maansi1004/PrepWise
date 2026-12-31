import { FolderOpen, RefreshCw, Sparkles, Search } from 'lucide-react';
import { noteColor, tilt } from '../lib/theme';

const NOTES = [
  [FolderOpen, 'Drop scattered links, docs, snippets & notes fast'],
  [Search, 'Find anything instantly by keyword or AI meaning'],
  [Sparkles, 'Auto-summaries, Vision OCR & copyable Markdown'],
  [RefreshCw, 'Optional spaced repetition, tasks & coding hub'],
];

// Shared frame for Login & Register: hardcover notebook cover on left, taped ivory sheet on right.
export default function AuthLayout({ children, folio = 'Member Access' }) {
  return (
    <div className="auth-page">
      <div className="auth-layout">
        <section className="auth-cover" aria-hidden="true">
          <div className="auth-cover-label">
            <span className="auth-cover-name">PrepAll</span>
            <span className="auth-cover-sub">personal knowledge &amp; study desk</span>
          </div>
          <p className="auth-cover-text">
            One calm, tactile workspace for your scattered links, PDFs, code snippets, project blueprints, and study decks — organized, AI-indexed, and searchable by meaning.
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
