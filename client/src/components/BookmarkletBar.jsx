import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Copy, Check, ExternalLink } from 'lucide-react';
import { buildClipperBookmarklet } from '../lib/bookmarklet';

export default function BookmarkletBar({ onNavigate }) {
  const [copied, setCopied] = useState(false);
  const [dragHint, setDragHint] = useState(false);
  const code = useMemo(() => buildClipperBookmarklet(), []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard restricted
    }
  };

  return (
    <div className="bookmarklet-bar" aria-label="1-Click Web Clipper Bookmarklet">
      <div className="bookmarklet-info">
        <span className="bookmarklet-kicker">1-Click Browser Web Clipper</span>
        <span className="meta">
          Drag <strong>Clip to PrepAll</strong> onto your browser&apos;s Bookmarks Bar — click it on any webpage to save the link &amp; highlighted text straight to your desk.
        </span>
        {dragHint && (
          <span className="bookmarklet-hint" role="status">
            Tip: Drag this button onto your Bookmarks Bar (Ctrl+Shift+B), or click Copy Code to paste it as a bookmark URL.
          </span>
        )}
      </div>

      <div className="bookmarklet-actions">
        <a
          ref={(el) => { if (el) el.setAttribute('href', code); }}
          className="bookmarklet-drag-pill"
          title="Drag me to your Bookmarks Bar!"
          onClick={(e) => {
            e.preventDefault();
            setDragHint(true);
          }}
        >
          <Bookmark size={13} /> Clip to PrepAll
        </a>
        <button
          type="button"
          className="btn btn-ghost btn-sm icon-btn"
          onClick={handleCopy}
        >
          {copied ? <><Check size={12} /> Copied Code</> : <><Copy size={12} /> Copy Code</>}
        </button>
        <Link
          to="/capture"
          className="btn btn-ghost btn-sm icon-btn"
          onClick={onNavigate}
        >
          <ExternalLink size={12} /> Web Clipper
        </Link>
      </div>
    </div>
  );
}
