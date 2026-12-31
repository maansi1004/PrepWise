import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  NotebookPen, CopyPlus, Search, Download, Link2, FileText, Image, StickyNote,
  ExternalLink, AlertCircle, LogIn,
} from 'lucide-react';
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import MarkdownContent from '../components/MarkdownContent';
import { errorMessage } from '../lib/format';
import { buildMarkdownExport, downloadTextFile } from '../lib/exportPack';
import { highlightFor } from '../lib/theme';

function publicTypeIcon(r) {
  if (r.mimeType?.startsWith('image/')) return [Image, 'var(--note-lilac)'];
  if (r.fileName) return [FileText, 'var(--note-orange)'];
  if (r.url) return [Link2, 'var(--note-blue)'];
  return [StickyNote, 'var(--note-yellow)'];
}

export default function SharedFolderPage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [pack, setPack] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [cloning, setCloning] = useState(false);
  const [cloneError, setCloneError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    api.get(`/public/shares/${token}`)
      .then((res) => { if (alive) setPack(res.data); })
      .catch((err) => { if (alive) setError(errorMessage(err, 'This shared folder link is unavailable or was revoked.')); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [token]);

  const filtered = useMemo(() => {
    const list = Array.isArray(pack?.resources) ? pack.resources : [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        r.title?.toLowerCase().includes(q) ||
        r.topic?.toLowerCase().includes(q) ||
        r.content?.toLowerCase().includes(q) ||
        r.summary?.toLowerCase().includes(q),
    );
  }, [pack, search]);

  const handleClone = async () => {
    setCloning(true);
    setCloneError('');
    try {
      const res = await api.post(`/public/shares/${token}/clone`);
      navigate(`/categories/${res.data.categoryId}`);
    } catch (err) {
      setCloneError(errorMessage(err, 'Could not copy this folder to your workspace'));
    } finally {
      setCloning(false);
    }
  };

  const handleDownloadMd = () => {
    if (!pack || !filtered.length) return;
    downloadTextFile(
      `${pack.categoryName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'shared-pack'}.md`,
      buildMarkdownExport(`${pack.subjectName} — ${pack.categoryName}`, filtered),
      'text/markdown;charset=utf-8',
    );
  };

  return (
    <div className="public-share-shell">
      <div className="notebook public-share-notebook">
        <span className="notebook-ribbon" aria-hidden="true" />
        <div className="notebook-folio">
          <Link to={user ? '/dashboard' : '/login'} className="public-brand-link">
            <span className="brand-logo"><NotebookPen size={18} /></span>
            <span>PrepAll Shared Desk</span>
          </Link>
          <span className="folio-stamp">Read-Only Shared Collection</span>
        </div>

        {loading ? (
          <p className="loading-text">Loading shared collection...</p>
        ) : error ? (
          <div className="empty-state">
            <span className="empty-state-icon" aria-hidden="true">
              <AlertCircle size={26} strokeWidth={1.8} />
            </span>
            <span className="empty-state-title">Shared collection unavailable</span>
            <span>{error}</span>
            <Link to={user ? '/dashboard' : '/login'} className="btn btn-primary btn-sm" style={{ marginTop: 10 }}>
              {user ? 'Back to My Desk' : 'Open PrepAll'}
            </Link>
          </div>
        ) : (
          <>
            <header className="page-header public-share-header">
              <div>
                <p className="kicker">
                  Shared Space · <strong>{pack.subjectName}</strong>
                </p>
                <h1 className="page-title">{pack.categoryName}</h1>
                <p className="page-subtitle">
                  {pack.count} shared resource{pack.count === 1 ? '' : 's'} — read notes, copy code snippets, or save a copy straight into your own PrepAll desk.
                </p>
              </div>

              <div className="public-share-ctas">
                {user ? (
                  <button
                    type="button"
                    className="btn btn-primary icon-btn"
                    disabled={cloning}
                    onClick={handleClone}
                  >
                    <CopyPlus size={16} />
                    {cloning ? 'Copying to Your Desk...' : 'Copy Folder to My PrepAll'}
                  </button>
                ) : (
                  <Link
                    to="/login"
                    state={{ from: `/share/${token}` }}
                    className="btn btn-primary icon-btn"
                  >
                    <LogIn size={16} /> Sign in to Copy to My PrepAll
                  </Link>
                )}
              </div>
            </header>

            {cloneError && <div className="alert" role="alert">{cloneError}</div>}

            <div className="toolbar-row">
              <div className="search-box">
                <Search size={17} className="search-icon" />
                <input
                  className="input"
                  placeholder="Search inside this shared folder..."
                  aria-label="Search shared resources"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {filtered.length > 0 && (
                <button type="button" className="btn btn-ghost btn-sm icon-btn" onClick={handleDownloadMd}>
                  <Download size={13} /> Export .md
                </button>
              )}
            </div>

            {filtered.length === 0 ? (
              <div className="empty-state">
                <span className="empty-state-title">No matching cards</span>
                <span>{pack.count === 0 ? 'This shared folder has no cards yet.' : 'Try clearing the search filter.'}</span>
              </div>
            ) : (
              <div className="resource-list">
                {filtered.map((r, i) => {
                  const [TypeIcon, chip] = publicTypeIcon(r);
                  const isImg = r.mimeType?.startsWith('image/');
                  return (
                    <div
                      key={r.id}
                      className={r.fileName ? 'resource-card has-file' : 'resource-card'}
                      style={{ '--i': i }}
                    >
                      <div className="resource-card-header">
                        <span className="type-chip" style={{ '--chip': chip }} aria-hidden="true">
                          <TypeIcon size={15} />
                        </span>
                        <span className="resource-title">{r.title}</span>
                        {r.topic && (
                          <span className="badge" style={{ '--hl': highlightFor(r.topic) }}>
                            {r.topic}
                          </span>
                        )}
                      </div>

                      {r.content && <MarkdownContent text={r.content} className="resource-content" />}
                      {r.summary && <p className="resource-content resource-summary">{r.summary}</p>}

                      <div>
                        {r.url && (
                          <div className="resource-link icon-inline">
                            <Link2 size={14} />{' '}
                            <a href={r.url} target="_blank" rel="noopener noreferrer">
                              {r.url} <ExternalLink size={11} />
                            </a>
                          </div>
                        )}
                        {r.fileUrl && !isImg && (
                          <div className="resource-file icon-inline">
                            <FileText size={14} />{' '}
                            <a href={r.fileUrl} target="_blank" rel="noopener noreferrer">
                              {r.fileName}
                            </a>
                          </div>
                        )}
                      </div>

                      {r.fileUrl && isImg && (
                        <a href={r.fileUrl} target="_blank" rel="noopener noreferrer" className="file-thumb-link">
                          <img src={r.fileUrl} alt={r.title} className="file-thumb" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
