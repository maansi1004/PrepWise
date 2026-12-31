import { useRef } from 'react';
import { Link2, FileText } from 'lucide-react';
import api from '../api/axios';
import MarkdownContent from './MarkdownContent';

// Signed file links expire after an hour. A link is used as-is while it is fresh;
// a page that has been open a long time asks the API for a new one on click.
const STALE_AFTER_MS = 50 * 60 * 1000;

// Shared by the category index-card list, library explorer, and spaced-repetition revision deck.
export default function ResourceBody({ r }) {
  const loadedAt = useRef(Date.now());

  const openFile = async (e) => {
    if (Date.now() - loadedAt.current < STALE_AFTER_MS) return; // fresh: let the link work normally
    e.preventDefault();
    try {
      const { data } = await api.get(`/categories/${r.categoryId}/resources/${r.id}/file-url`);
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch {
      window.open(r.fileUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const isImage = r.mimeType?.startsWith('image/');

  return (
    <>
      {r.content && <MarkdownContent text={r.content} className="resource-content" />}
      {r.summary && <p className="resource-content resource-summary">{r.summary}</p>}
      <div>
        {r.url && (
          <div className="resource-link icon-inline">
            <Link2 size={14} />{' '}
            <a href={r.url} target="_blank" rel="noopener noreferrer">{r.url}</a>
          </div>
        )}
        {r.fileUrl && !isImage && (
          <div className="resource-file icon-inline">
            <FileText size={14} />{' '}
            <a href={r.fileUrl} target="_blank" rel="noopener noreferrer" onClick={openFile}>{r.fileName}</a>
          </div>
        )}
        {!r.fileUrl && r.fileName && (
          <div className="resource-file icon-inline">
            <FileText size={14} />{' '}
            <span>{r.fileName} <span className="meta">(link unavailable, try reloading)</span></span>
          </div>
        )}
      </div>
      {r.fileUrl && isImage && (
        <a
          href={r.fileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="file-thumb-link"
          onClick={openFile}
        >
          <img src={r.fileUrl} alt={r.title} className="file-thumb" />
        </a>
      )}
    </>
  );
}
