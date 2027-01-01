import { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Layers, Search, Star, Link2, FileText, Image, StickyNote, FolderOpen,
  FolderInput, Trash2, Download, Inbox, Bookmark, MoreHorizontal,
} from 'lucide-react';
import api from '../api/axios';
import Shell from '../components/Shell';
import ResourceBody from '../components/ResourceBody';
import BookmarkletBar from '../components/BookmarkletBar';
import { errorMessage, reviewLabel } from '../lib/format';
import { buildMarkdownExport, buildJsonExport, downloadTextFile } from '../lib/exportPack';
import { highlightFor } from '../lib/theme';

export function resourceKind(r) {
  if (r.mimeType?.startsWith('image/')) return 'image';
  if (r.fileName || r.mimeType) return 'file';
  if (r.url) return 'link';
  return 'note';
}

function iconForKind(kind) {
  if (kind === 'image') return [Image, 'var(--note-lilac)'];
  if (kind === 'file') return [FileText, 'var(--note-orange)'];
  if (kind === 'link') return [Link2, 'var(--note-blue)'];
  return [StickyNote, 'var(--note-yellow)'];
}

export default function LibraryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialFilter = searchParams.get('filter') || 'all';
  const initialStatus = searchParams.get('status') || 'all';

  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState(initialFilter);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [activeTag, setActiveTag] = useState('');
  const [showClipperBar, setShowClipperBar] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');

  // Inline folder move state
  const [movingId, setMovingId] = useState(null);
  const [moveSubjects, setMoveSubjects] = useState([]);
  const [moveSubjectId, setMoveSubjectId] = useState('');
  const [moveCategories, setMoveCategories] = useState([]);
  const [moveCategoryId, setMoveCategoryId] = useState('');
  const [moveBusy, setMoveBusy] = useState(false);

  const load = () =>
    api.get('/resources')
      .then((res) => { if (Array.isArray(res.data)) setResources(res.data); })
      .catch((err) => setPageError(errorMessage(err, 'Could not load your resource library')))
      .finally(() => setLoading(false));

  useEffect(() => {
    load();
    const onCaptured = (e) => {
      if (e.detail?.id) {
        setResources((prev) => [e.detail, ...prev.filter((x) => x.id !== e.detail.id)]);
      }
    };
    window.addEventListener('prepall:captured', onCaptured);
    return () => window.removeEventListener('prepall:captured', onCaptured);
  }, []);

  useEffect(() => {
    if (!openMenuId && !toolsOpen) return undefined;
    const onPointerDown = (e) => {
      if (!e.target.closest?.('.more-menu-wrap')) {
        setOpenMenuId(null);
        setToolsOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpenMenuId(null);
        setToolsOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId, toolsOpen]);

  const selectFilter = (key) => {
    setTypeFilter(key);
    const next = new URLSearchParams(searchParams);
    if (key === 'all') next.delete('filter');
    else next.set('filter', key);
    setSearchParams(next, { replace: true });
  };

  const selectStatusFilter = (key) => {
    setStatusFilter(key);
    const next = new URLSearchParams(searchParams);
    if (key === 'all') next.delete('status');
    else next.set('status', key);
    setSearchParams(next, { replace: true });
  };

  const counts = useMemo(() => {
    const out = {
      pinned: 0,
      link: 0,
      file: 0,
      image: 0,
      note: 0,
      to_read: 0,
      reference: 0,
      pinned_ref: 0,
      study: 0,
      archived: 0,
    };
    for (const r of resources) {
      if (r.pinned) out.pinned += 1;
      out[resourceKind(r)] += 1;
      const st = r.status || 'study';
      if (out[st] !== undefined) out[st] += 1;
      if (r.pinned && st === 'reference') out.pinned_ref += 1;
    }
    return out;
  }, [resources]);

  const topTags = useMemo(() => {
    const freq = new Map();
    for (const r of resources) {
      const t = r.topic?.trim();
      if (!t) continue;
      freq.set(t, (freq.get(t) || 0) + 1);
    }
    return [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([tag, count]) => ({ tag, count }));
  }, [resources]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return resources
      .filter((r) => {
        const st = r.status || 'study';
        if (statusFilter === 'pinned_ref' && !(r.pinned && st === 'reference')) return false;
        if (['to_read', 'reference', 'study', 'archived'].includes(statusFilter) && st !== statusFilter) {
          return false;
        }
        if (typeFilter === 'pinned' && !r.pinned) return false;
        if (['link', 'file', 'image', 'note'].includes(typeFilter) && resourceKind(r) !== typeFilter) {
          return false;
        }
        if (activeTag && (r.topic || '').toLowerCase() !== activeTag.toLowerCase()) {
          return false;
        }
        if (!q) return true;
        const hay = [
          r.title,
          r.topic,
          r.content,
          r.summary,
          r.url,
          r.fileName,
          r.category?.name,
          r.category?.subject?.name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  }, [resources, typeFilter, statusFilter, activeTag, search]);

  const handleStatusChange = async (r, nextStatus) => {
    setPageError('');
    try {
      const res = await api.post(`/resources/${r.id}/status`, { status: nextStatus });
      const saved = res.data?.status || nextStatus;
      setResources((rs) => rs.map((x) => (x.id === r.id ? { ...x, status: saved } : x)));
    } catch (err) {
      setPageError(errorMessage(err, 'Could not update card mode'));
    }
  };

  const handleTogglePin = async (r) => {
    const nextPinned = !r.pinned;
    setPageError('');
    try {
      const res = await api.post(`/resources/${r.id}/pin`, { pinned: nextPinned });
      const confirmed = res.data?.pinned ?? nextPinned;
      setResources((rs) => rs.map((x) => (x.id === r.id ? { ...x, pinned: confirmed } : x)));
    } catch (err) {
      setPageError(errorMessage(err, 'Could not update pin'));
    }
  };

  const openMovePanel = async (r) => {
    setOpenMenuId(null);
    if (movingId === r.id) {
      setMovingId(null);
      return;
    }
    setMovingId(r.id);
    try {
      let subs = moveSubjects;
      if (!subs.length) {
        const res = await api.get('/subjects');
        subs = Array.isArray(res.data) ? res.data : [];
        setMoveSubjects(subs);
      }
      if (subs[0]) {
        const subId = subs[0].id;
        setMoveSubjectId(subId);
        const catRes = await api.get(`/subjects/${subId}/categories`);
        const cats = (Array.isArray(catRes.data) ? catRes.data : []).filter((c) => c.id !== r.categoryId);
        setMoveCategories(cats);
        setMoveCategoryId(cats[0]?.id || '');
      }
    } catch (err) {
      setPageError(errorMessage(err, 'Could not load folders'));
    }
  };

  const handleMoveSubjectChange = async (nextSubId, currentCatId) => {
    setMoveSubjectId(nextSubId);
    setMoveCategoryId('');
    if (!nextSubId) {
      setMoveCategories([]);
      return;
    }
    try {
      const catRes = await api.get(`/subjects/${nextSubId}/categories`);
      const cats = (Array.isArray(catRes.data) ? catRes.data : []).filter((c) => c.id !== currentCatId);
      setMoveCategories(cats);
      setMoveCategoryId(cats[0]?.id || '');
    } catch {
      setMoveCategories([]);
    }
  };

  const handleConfirmMove = async (r) => {
    if (!moveCategoryId) return;
    setMoveBusy(true);
    setPageError('');
    try {
      const res = await api.post(`/resources/${r.id}/move`, { targetCategoryId: moveCategoryId });
      setResources((rs) => rs.map((x) => (x.id === r.id ? { ...x, ...res.data } : x)));
      setMovingId(null);
      setNotice(
        `Moved "${r.title}" to ${res.data.category?.subject?.name} → ${res.data.category?.name}.`,
      );
    } catch (err) {
      setPageError(errorMessage(err, 'Could not move resource'));
    } finally {
      setMoveBusy(false);
    }
  };

  const handleDelete = async (r) => {
    setOpenMenuId(null);
    if (!window.confirm(`Delete "${r.title}"?`)) return;
    try {
      await api.delete(`/categories/${r.categoryId}/resources/${r.id}`);
      setResources((rs) => rs.filter((x) => x.id !== r.id));
    } catch (err) {
      setPageError(errorMessage(err, 'Could not delete resource'));
    }
  };

  const handleExport = (format) => {
    setToolsOpen(false);
    if (!filtered.length) return;
    const today = new Date().toISOString().slice(0, 10);
    if (format === 'md') {
      downloadTextFile(
        `prepall-library-${today}.md`,
        buildMarkdownExport('PrepAll Resource Library', filtered),
        'text/markdown;charset=utf-8',
      );
    } else {
      downloadTextFile(
        `prepall-library-${today}.json`,
        buildJsonExport('PrepAll Resource Library', filtered),
        'application/json;charset=utf-8',
      );
    }
  };

  return (
    <Shell backTo="/dashboard" backLabel="Spaces" folio="Universal Library · All Resources">
      <header className="page-header">
        <h1 className="page-title">All Resources</h1>
        <p className="page-subtitle">
          Every link, document, image, snippet, and note across all your spaces in one calm, filterable view.
        </p>
      </header>

      {pageError && <div className="alert" role="alert">{pageError}</div>}
      {notice && <div className="auth-notice" role="status">{notice}</div>}

      <div className={`toolbar-row${toolsOpen ? ' menu-open' : ''}`}>
        <div className="search-box">
          <Search size={17} className="search-icon" />
          <input
            className="input"
            placeholder="Search by title, tag, URL, filename, or content..."
            aria-label="Filter all resources"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className="input compact-filter-select"
          aria-label="Filter by workflow mode"
          value={statusFilter}
          onChange={(e) => selectStatusFilter(e.target.value)}
        >
          <option value="all">All Modes</option>
          <option value="to_read">To Read ({counts.to_read})</option>
          <option value="reference">Reference ({counts.reference})</option>
          <option value="pinned_ref">★ Pinned Reference ({counts.pinned_ref})</option>
          <option value="study">In Revise ({counts.study})</option>
          <option value="archived">Archived ({counts.archived})</option>
        </select>

        {topTags.length > 0 && (
          <select
            className="input compact-filter-select"
            aria-label="Filter by topic tag"
            value={activeTag}
            onChange={(e) => setActiveTag(e.target.value)}
          >
            <option value="">All Tags</option>
            {topTags.map(({ tag, count }) => (
              <option key={tag} value={tag}>
                #{tag} ({count})
              </option>
            ))}
          </select>
        )}

        <div className="more-menu-wrap">
          <button
            type="button"
            className="btn btn-ghost btn-sm icon-btn"
            aria-label="Library tools"
            aria-expanded={toolsOpen}
            onClick={() => {
              setOpenMenuId(null);
              setToolsOpen((v) => !v);
            }}
          >
            <MoreHorizontal size={15} />
          </button>
          {toolsOpen && (
            <div className="more-popover" role="menu" aria-label="Library tools menu">
              <button
                type="button"
                className="more-item"
                role="menuitem"
                onClick={() => {
                  setToolsOpen(false);
                  setShowClipperBar((v) => !v);
                }}
              >
                <Bookmark size={14} /> {showClipperBar ? 'Hide Web Clipper' : '1-Click Web Clipper'}
              </button>
              {filtered.length > 0 && (
                <>
                  <button
                    type="button"
                    className="more-item"
                    role="menuitem"
                    onClick={() => handleExport('md')}
                  >
                    <Download size={14} /> Export Markdown (.md)
                  </button>
                  <button
                    type="button"
                    className="more-item"
                    role="menuitem"
                    onClick={() => handleExport('json')}
                  >
                    <Download size={14} /> Export JSON (.json)
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {showClipperBar && <BookmarkletBar />}

      <div className="library-filter-bar" role="group" aria-label="Filter by resource type">
        {[
          ['all', `All (${resources.length})`],
          ['pinned', `★ Pinned (${counts.pinned})`],
          ['link', `Links (${counts.link})`],
          ['file', `Files & Docs (${counts.file})`],
          ['image', `Images (${counts.image})`],
          ['note', `Notes & Snippets (${counts.note})`],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`marked-filter-chip${typeFilter === key ? ' active' : ''}`}
            aria-pressed={typeFilter === key}
            onClick={() => selectFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="loading-text">Loading...</p>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true">
            {resources.length === 0 ? <Inbox size={26} strokeWidth={1.8} /> : <Layers size={26} strokeWidth={1.8} />}
          </span>
          <span className="empty-state-title">
            {resources.length === 0 ? 'Your library is empty' : 'No matching resources'}
          </span>
          <span>
            {resources.length === 0
              ? 'Press Ctrl+K (or click Quick Capture in the sidebar) to drop your first link, note, snippet, or file.'
              : 'Try clearing the active type, mode, tag, or search filter.'}
          </span>
        </div>
      ) : (
        <div className="resource-list">
          {filtered.map((r, i) => {
            const kind = resourceKind(r);
            const [TypeIcon, chip] = iconForKind(kind);
            const folderPath = r.category?.subject?.name
              ? `${r.category.subject.name} → ${r.category.name}`
              : 'Folder';
            const st = r.status || 'study';
            const modeStamp =
              st !== 'study'
                ? st === 'to_read'
                  ? ['to read', 'review-stamp to-read']
                  : st === 'reference'
                    ? [reviewLabel(r), 'review-stamp reference']
                    : ['archived', 'review-stamp archived']
                : null;
            return (
              <div
                key={r.id}
                className={`${r.fileName ? 'resource-card has-file' : 'resource-card'}${r.pinned ? ' is-pinned' : ''}${st === 'archived' ? ' is-archived' : ''}${openMenuId === r.id ? ' menu-open' : ''}`}
                style={{ '--i': i }}
              >
                <div className="resource-card-header">
                  <span className="type-chip" style={{ '--chip': chip }} aria-hidden="true">
                    <TypeIcon size={15} />
                  </span>
                  <span className="resource-title">{r.title}</span>
                  {modeStamp && <span className={modeStamp[1]}>{modeStamp[0]}</span>}
                  {r.topic && (
                    <span className="badge" style={{ '--hl': highlightFor(r.topic) }}>
                      {r.topic}
                    </span>
                  )}
                  <Link to={`/categories/${r.categoryId}`} className="library-folder-pill">
                    <FolderOpen size={11} /> {folderPath}
                  </Link>
                  <button
                    type="button"
                    className={`pin-icon-btn${r.pinned ? ' active' : ''}`}
                    aria-label={r.pinned ? `Unpin ${r.title}` : `Pin ${r.title}`}
                    title={r.pinned ? 'Unpin card' : 'Pin card'}
                    onClick={() => handleTogglePin(r)}
                  >
                    <Star size={14} className={r.pinned ? 'pin-star-filled' : ''} />
                  </button>
                </div>

                <ResourceBody r={r} />

                <div className="action-row calm-action-row">
                  <div className="calm-actions-left">
                    <select
                      className={`status-mode-select mode-${st}`}
                      aria-label={`Mode for ${r.title}`}
                      value={st}
                      onChange={(e) => handleStatusChange(r, e.target.value)}
                    >
                      <option value="study">In Revise</option>
                      <option value="to_read">To Read</option>
                      <option value="reference">Reference</option>
                      <option value="archived">Archived</option>
                    </select>
                    <Link to={`/categories/${r.categoryId}`} className="btn btn-ghost btn-sm icon-btn">
                      <FolderOpen size={12} /> Open folder
                    </Link>
                  </div>

                  <div className="more-menu-wrap">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm icon-btn"
                      aria-label={`More actions for ${r.title}`}
                      aria-expanded={openMenuId === r.id}
                      onClick={() => {
                        setToolsOpen(false);
                        setOpenMenuId(openMenuId === r.id ? null : r.id);
                      }}
                    >
                      <MoreHorizontal size={15} />
                    </button>
                    {openMenuId === r.id && (
                      <div className="more-popover" role="menu" aria-label={`Actions for ${r.title}`}>
                        <button
                          type="button"
                          className="more-item"
                          role="menuitem"
                          onClick={() => openMovePanel(r)}
                        >
                          <FolderInput size={13} /> Move to folder
                        </button>
                        <div className="more-divider" />
                        <button
                          type="button"
                          className="more-item danger"
                          role="menuitem"
                          onClick={() => handleDelete(r)}
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {movingId === r.id && (
                  <div className="move-row" role="group" aria-label={`Move ${r.title}`}>
                    <span className="meta">Move to:</span>
                    <select
                      className="input move-select"
                      aria-label="Destination subject"
                      value={moveSubjectId}
                      onChange={(e) => handleMoveSubjectChange(e.target.value, r.categoryId)}
                    >
                      {moveSubjects.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                    <select
                      className="input move-select"
                      aria-label="Destination folder"
                      value={moveCategoryId}
                      onChange={(e) => setMoveCategoryId(e.target.value)}
                    >
                      {moveCategories.length === 0 ? (
                        <option value="">No other folders in this subject</option>
                      ) : (
                        moveCategories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!moveCategoryId || moveBusy}
                      onClick={() => handleConfirmMove(r)}
                    >
                      {moveBusy ? 'Moving...' : 'Move Card'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setMovingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Shell>
  );
}
