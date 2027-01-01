import { useState, useEffect, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Plus, Pencil, CheckCircle2, Trash2, Sparkles, Inbox, Search, StickyNote, Link2, FileText,
  Image, Paperclip, Presentation, FileSpreadsheet, Layers, Brain, Flame, Star, FolderInput,
  Download, ListPlus, Share2, Copy, Check, ExternalLink, MoreHorizontal,
} from 'lucide-react';
import api from '../api/axios';
import Shell from '../components/Shell';
import ResourceBody from '../components/ResourceBody';
import { errorMessage, reviewLabel, isMarkedOrDue } from '../lib/format';
import { syncCategoryResources, syncResourceRating, removeMarkedResource } from '../lib/revisionStore';
import { buildMarkdownExport, buildJsonExport, downloadTextFile } from '../lib/exportPack';
import { highlightFor } from '../lib/theme';

const EMPTY = { title: '', topic: '', content: '', url: '', status: 'study' };
const RATINGS = [
  ['again', 'Again', 'rate-again'],
  ['hard', 'Hard', 'rate-hard'],
  ['good', 'Good', 'rate-good'],
  ['easy', 'Easy', 'rate-easy'],
];
const ACCEPT = '.pdf,.png,.jpg,.jpeg,.gif,.webp,.avif,.bmp,.txt,.md,.csv,.docx,.pptx,.xlsx';

function typeOf(r) {
  if (r.mimeType?.startsWith('image/')) return [Image, 'var(--note-lilac)'];
  if (r.mimeType?.includes('presentation') || r.fileName?.toLowerCase().endsWith('.pptx')) {
    return [Presentation, 'var(--note-pink)'];
  }
  if (
    r.mimeType?.includes('spreadsheet') ||
    r.mimeType === 'text/csv' ||
    /\.(xlsx|csv)$/i.test(r.fileName || '')
  ) {
    return [FileSpreadsheet, 'var(--note-green)'];
  }
  if (r.fileName) return [FileText, 'var(--note-orange)'];
  if (r.url) return [Link2, 'var(--note-blue)'];
  return [StickyNote, 'var(--note-yellow)'];
}

function stampClass(label) {
  if (label === 'marked for review') return 'review-stamp marked';
  if (label === 'due now') return 'review-stamp due';
  if (label === 'to read') return 'review-stamp to-read';
  if (label === 'reference' || label === 'pinned reference') return 'review-stamp reference';
  if (label === 'archived') return 'review-stamp archived';
  if (label === 'not reviewed yet') return 'review-stamp';
  return 'review-stamp fresh';
}

export default function CategoryPage() {
  const { categoryId } = useParams();
  const base = `/categories/${categoryId}/resources`;

  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [onlyMarked, setOnlyMarked] = useState(false);
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [showForm, setShowForm] = useState(false);
  const [showBatchLinks, setShowBatchLinks] = useState(false);
  const [batchUrlsText, setBatchUrlsText] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [summarizingId, setSummarizingId] = useState(null);
  const [flashcardBusyId, setFlashcardBusyId] = useState(null);
  const [ratingOpenId, setRatingOpenId] = useState(null);

  // Progressive disclosure menus (keeps cards & toolbar calm and uncluttered)
  const [openMenuId, setOpenMenuId] = useState(null);
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);

  // Lazy Move-to-Folder state
  const [movingId, setMovingId] = useState(null);
  const [moveSubjects, setMoveSubjects] = useState([]);
  const [moveSubjectId, setMoveSubjectId] = useState('');
  const [moveCategories, setMoveCategories] = useState([]);
  const [moveCategoryId, setMoveCategoryId] = useState('');
  const [moveBusy, setMoveBusy] = useState(false);

  // Lazy Share-Folder panel state
  const [shareOpen, setShareOpen] = useState(false);
  const [shareInfo, setShareInfo] = useState(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  const [error, setError] = useState('');
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');

  const load = () =>
    api.get(base)
      .then((res) => {
        setResources(res.data);
        syncCategoryResources(res.data);
      })
      .catch((err) => setPageError(errorMessage(err, 'Could not load resources')))
      .finally(() => setLoading(false));

  useEffect(() => {
    load();
    const onCaptured = (e) => {
      if (e.detail?.categoryId === categoryId) {
        setResources((prev) => [e.detail, ...prev.filter((x) => x.id !== e.detail.id)]);
      }
    };
    window.addEventListener('prepall:captured', onCaptured);
    return () => window.removeEventListener('prepall:captured', onCaptured);
  }, [categoryId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close open dropdown menus when clicking outside or pressing Escape.
  useEffect(() => {
    if (!openMenuId && !folderMenuOpen) return undefined;
    const onPointerDown = (e) => {
      if (!e.target.closest?.('.more-menu-wrap')) {
        setOpenMenuId(null);
        setFolderMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpenMenuId(null);
        setFolderMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId, folderMenuOpen]);

  const setField = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY);
    setFile(null);
    setError('');
  };

  const startEdit = (r) => {
    setOpenMenuId(null);
    setEditingId(r.id);
    setForm({
      title: r.title,
      topic: r.topic || '',
      content: r.content || '',
      url: r.url || '',
      status: r.status || 'study',
    });
    setFile(null);
    setError('');
    setShowBatchLinks(false);
    setShowForm(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) { setError('Title is required'); return; }
    setError('');
    setSubmitting(true);
    try {
      if (editingId) {
        const { status, ...patchFields } = form;
        await api.patch(`${base}/${editingId}`, patchFields);
        const existing = resources.find((x) => x.id === editingId);
        if (status && status !== (existing?.status || 'study')) {
          await api.post(`/resources/${editingId}/status`, { status });
        }
      } else {
        const data = new FormData();
        data.append('title', form.title);
        data.append('topic', form.topic);
        if (form.content) data.append('content', form.content);
        if (form.url) data.append('url', form.url);
        if (form.status && form.status !== 'study') data.append('status', form.status);
        if (file) data.append('file', file);
        await api.post(base, data);
      }
      await load();
      closeForm();
    } catch (err) {
      setError(errorMessage(err, 'Failed to save resource'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBatchImport = async (e) => {
    e.preventDefault();
    if (!batchUrlsText.trim()) return;
    setBatchBusy(true);
    setPageError('');
    setNotice('');
    try {
      const res = await api.post(`${base}/batch-links`, { rawUrls: batchUrlsText });
      const created = Array.isArray(res.data?.resources) ? res.data.resources : [];
      setResources((prev) => [...created, ...prev]);
      setBatchUrlsText('');
      setShowBatchLinks(false);
      setNotice(`Imported ${created.length} link${created.length === 1 ? '' : 's'} into this folder!`);
    } catch (err) {
      setPageError(errorMessage(err, 'Could not batch-import links'));
    } finally {
      setBatchBusy(false);
    }
  };

  const handleDelete = async (id) => {
    setOpenMenuId(null);
    if (!window.confirm('Delete this resource?')) return;
    try {
      await api.delete(`${base}/${id}`);
      setResources((rs) => rs.filter((r) => r.id !== id));
      removeMarkedResource(id);
    } catch (err) {
      setPageError(errorMessage(err, 'Could not delete resource'));
    }
  };

  const toggleSharePanel = async () => {
    const nextOpen = !shareOpen;
    setShareOpen(nextOpen);
    setFolderMenuOpen(false);
    if (nextOpen && shareInfo === null) {
      setShareBusy(true);
      try {
        const res = await api.get(`/categories/${categoryId}/share`);
        setShareInfo(res.data);
      } catch (err) {
        setPageError(errorMessage(err, 'Could not load share status'));
      } finally {
        setShareBusy(false);
      }
    }
  };

  const handleEnableShare = async () => {
    setShareBusy(true);
    setPageError('');
    try {
      const res = await api.post(`/categories/${categoryId}/share`);
      setShareInfo(res.data);
    } catch (err) {
      setPageError(errorMessage(err, 'Could not create public share link'));
    } finally {
      setShareBusy(false);
    }
  };

  const handleRevokeShare = async () => {
    setShareBusy(true);
    setPageError('');
    try {
      await api.delete(`/categories/${categoryId}/share`);
      setShareInfo({ shared: false, token: null });
      setShareCopied(false);
    } catch (err) {
      setPageError(errorMessage(err, 'Could not stop sharing folder'));
    } finally {
      setShareBusy(false);
    }
  };

  const copyShareUrl = async (url) => {
    try {
      await navigator.clipboard?.writeText(url);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 1800);
    } catch {
      // Clipboard restricted
    }
  };

  const handleStatusChange = async (r, nextStatus) => {
    setPageError('');
    try {
      const res = await api.post(`/resources/${r.id}/status`, { status: nextStatus });
      const saved = res.data?.status || nextStatus;
      const updated = { ...r, status: saved };
      setResources((rs) => rs.map((x) => (x.id === r.id ? updated : x)));
      syncResourceRating(updated);
      setNotice(
        saved === 'study'
          ? `Added "${r.title}" to your Revise study deck.`
          : `Set "${r.title}" to ${saved === 'to_read' ? 'To Read' : saved === 'reference' ? 'Reference' : 'Archived'} (excluded from Revise).`,
      );
    } catch (err) {
      setPageError(errorMessage(err, 'Could not update card status'));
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
      setPageError(errorMessage(err, 'Could not update pin state'));
    }
  };

  const openMovePanel = async (r) => {
    setOpenMenuId(null);
    if (movingId === r.id) {
      setMovingId(null);
      return;
    }
    setMovingId(r.id);
    if (!moveSubjects.length) {
      try {
        const res = await api.get('/subjects');
        const list = Array.isArray(res.data) ? res.data : [];
        setMoveSubjects(list);
        if (list[0]) {
          setMoveSubjectId(list[0].id);
          const catRes = await api.get(`/subjects/${list[0].id}/categories`);
          const cats = (Array.isArray(catRes.data) ? catRes.data : []).filter((c) => c.id !== categoryId);
          setMoveCategories(cats);
          setMoveCategoryId(cats[0]?.id || '');
        }
      } catch (err) {
        setPageError(errorMessage(err, 'Could not load folders for move'));
      }
    }
  };

  const handleMoveSubjectChange = async (nextSubId) => {
    setMoveSubjectId(nextSubId);
    setMoveCategoryId('');
    if (!nextSubId) {
      setMoveCategories([]);
      return;
    }
    try {
      const catRes = await api.get(`/subjects/${nextSubId}/categories`);
      const cats = (Array.isArray(catRes.data) ? catRes.data : []).filter((c) => c.id !== categoryId);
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
      setResources((rs) => rs.filter((x) => x.id !== r.id));
      setMovingId(null);
      const destLabel = res.data?.category?.subject?.name
        ? `${res.data.category.subject.name} → ${res.data.category.name}`
        : 'target folder';
      setNotice(`Moved "${r.title}" to ${destLabel}.`);
    } catch (err) {
      setPageError(errorMessage(err, 'Could not move resource'));
    } finally {
      setMoveBusy(false);
    }
  };

  const handleRate = async (id, rating) => {
    try {
      const res = await api.post(`${base}/${id}/rate`, { rating });
      const existing = resources.find((r) => r.id === id);
      const isFlagged = rating === 'hard' || rating === 'again';
      const fallback = existing
        ? {
            ...existing,
            status: 'study',
            dateRevised: new Date().toISOString(),
            intervalDays: isFlagged ? 0 : 1,
            nextReviewDate: isFlagged
              ? new Date().toISOString()
              : new Date(Date.now() + 86400000).toISOString(),
          }
        : res.data;
      const updated = res.data?.nextReviewDate ? { ...existing, ...res.data, status: 'study' } : fallback;
      setResources((rs) => rs.map((r) => (r.id === id ? updated : r)));
      syncResourceRating(updated);
      setRatingOpenId(null);
      setPageError('');
      setNotice(
        isFlagged
          ? `Marked "${updated.title}" for review — added to Revise & Tasks.`
          : '',
      );
    } catch (err) {
      setPageError(errorMessage(err, 'Could not save your rating'));
    }
  };

  const handleSummarize = async (r) => {
    setSummarizingId(r.id);
    setPageError('');
    setNotice('');
    try {
      const res = await api.post(`${base}/${r.id}/summarize`);
      setResources((rs) => rs.map((x) => (x.id === r.id ? { ...x, ...res.data } : x)));
    } catch (err) {
      setPageError(errorMessage(err, 'Failed to generate summary'));
    } finally {
      setSummarizingId(null);
    }
  };

  const handleMakeFlashcards = async (r) => {
    setOpenMenuId(null);
    setFlashcardBusyId(r.id);
    setPageError('');
    setNotice('');
    try {
      const res = await api.post(`${base}/${r.id}/flashcards`, { count: 4 });
      const cards = Array.isArray(res.data?.cards) ? res.data.cards : [];
      setResources((rs) => [...cards, ...rs]);
      setNotice(`Created ${cards.length} atomic Q&A flashcards from "${r.title}" — ready in Revise!`);
    } catch (err) {
      setPageError(errorMessage(err, 'Failed to generate flashcards'));
    } finally {
      setFlashcardBusyId(null);
    }
  };

  const handleExport = (format) => {
    setFolderMenuOpen(false);
    if (!filtered.length) return;
    if (format === 'md') {
      downloadTextFile(
        `prepall-folder-${categoryId.slice(0, 8)}.md`,
        buildMarkdownExport('PrepAll Folder Export', filtered),
        'text/markdown;charset=utf-8',
      );
    } else {
      downloadTextFile(
        `prepall-folder-${categoryId.slice(0, 8)}.json`,
        buildJsonExport('PrepAll Folder Export', filtered),
        'application/json;charset=utf-8',
      );
    }
  };

  const markedInFolder = useMemo(
    () => resources.filter((r) => isMarkedOrDue(r)).length,
    [resources],
  );
  const pinnedInFolder = useMemo(
    () => resources.filter((r) => r.pinned).length,
    [resources],
  );

  const statusCounts = useMemo(() => {
    const out = { to_read: 0, reference: 0, study: 0, archived: 0 };
    for (const r of resources) {
      const s = r.status || 'study';
      if (out[s] !== undefined) out[s] += 1;
    }
    return out;
  }, [resources]);

  const hasNonStudyModes =
    statusCounts.to_read > 0 || statusCounts.reference > 0 || statusCounts.archived > 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = resources.filter((r) => {
      const s = r.status || 'study';
      if (statusFilter !== 'all' && s !== statusFilter) return false;
      if (onlyMarked && !isMarkedOrDue(r)) return false;
      if (onlyPinned && !r.pinned) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.topic?.toLowerCase().includes(q) ||
        r.content?.toLowerCase().includes(q)
      );
    });
    return [...matched].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  }, [resources, search, onlyMarked, onlyPinned, statusFilter]);

  return (
    <Shell backTo="/dashboard" backLabel="Spaces" folio="Folder · Resource Cards">
      <header className="page-header">
        <h1 className="page-title">Resources</h1>
        <p className="page-subtitle">
          Notes, code snippets, bookmarks, diagrams, and documents — organized cleanly and searchable by meaning.
        </p>
      </header>

      {pageError && <div className="alert" role="alert">{pageError}</div>}
      {notice && <div className="auth-notice" role="status">{notice}</div>}

      <div className={`toolbar-row${folderMenuOpen ? ' menu-open' : ''}`}>
        <div className="search-box">
          <Search size={17} className="search-icon" />
          <input
            className="input"
            placeholder="Filter cards by title, tag, or content..."
            aria-label="Filter resources"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {!loading && resources.length > 0 && (
          <>
            <span className="section-count">
              {filtered.length} {filtered.length === 1 ? 'card' : 'cards'}
            </span>
            {hasNonStudyModes && (
              <select
                className="input compact-filter-select"
                aria-label="Filter folder by mode"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All modes ({resources.length})</option>
                <option value="to_read">To Read ({statusCounts.to_read})</option>
                <option value="reference">Reference ({statusCounts.reference})</option>
                <option value="study">In Revise ({statusCounts.study})</option>
                <option value="archived">Archived ({statusCounts.archived})</option>
              </select>
            )}
            {pinnedInFolder > 0 && (
              <button
                type="button"
                className={`marked-filter-chip${onlyPinned ? ' active' : ' has-marked'}`}
                aria-pressed={onlyPinned}
                onClick={() => setOnlyPinned((v) => !v)}
              >
                <Star size={12} />
                <span>{pinnedInFolder} pinned</span>
              </button>
            )}
            <button
              type="button"
              className={`marked-filter-chip${onlyMarked ? ' active' : ''}${markedInFolder > 0 ? ' has-marked' : ''}`}
              aria-pressed={onlyMarked}
              onClick={() => setOnlyMarked((v) => !v)}
            >
              <Flame size={13} />
              <span>{markedInFolder} marked for review</span>
            </button>
          </>
        )}

        <button
          type="button"
          className="btn btn-ghost btn-sm icon-btn"
          aria-expanded={shareOpen}
          onClick={toggleSharePanel}
        >
          <Share2 size={13} /> Share Folder
        </button>

        <div className="more-menu-wrap">
          <button
            type="button"
            className="btn btn-ghost btn-sm icon-btn"
            aria-label="Folder tools"
            aria-expanded={folderMenuOpen}
            onClick={() => {
              setOpenMenuId(null);
              setFolderMenuOpen((v) => !v);
            }}
          >
            <MoreHorizontal size={15} />
          </button>
          {folderMenuOpen && (
            <div className="more-popover" role="menu" aria-label="Folder tools menu">
              <button
                type="button"
                className="more-item"
                role="menuitem"
                onClick={() => {
                  setFolderMenuOpen(false);
                  setShowForm(false);
                  setShowBatchLinks(true);
                }}
              >
                <ListPlus size={14} /> Batch Import Links
              </button>
              {resources.length > 0 && (
                <>
                  <Link
                    to={`/prep?mode=quiz&categoryId=${categoryId}`}
                    className="more-item"
                    role="menuitem"
                    onClick={() => setFolderMenuOpen(false)}
                  >
                    <Brain size={14} /> Quiz This Folder
                  </Link>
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

      {shareOpen && (
        <section className="share-folder-panel" aria-label="Share Folder">
          {shareBusy && !shareInfo ? (
            <span className="meta">Checking share link...</span>
          ) : shareInfo?.shared && shareInfo?.token ? (
            <div className="share-active-row">
              <div className="share-url-wrap">
                <span className="field-label" style={{ marginBottom: 2 }}>
                  Public Read-Only Link (anyone with link can view &amp; clone)
                </span>
                <input
                  className="input share-url-input"
                  aria-label="Public share URL"
                  readOnly
                  value={`${window.location.origin}/share/${shareInfo.token}`}
                />
              </div>
              <div className="share-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm icon-btn"
                  onClick={() => copyShareUrl(`${window.location.origin}/share/${shareInfo.token}`)}
                >
                  {shareCopied ? <><Check size={13} /> Copied Link</> : <><Copy size={13} /> Copy Link</>}
                </button>
                <Link
                  to={`/share/${shareInfo.token}`}
                  className="btn btn-ghost btn-sm icon-btn"
                >
                  <ExternalLink size={13} /> Preview
                </Link>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={shareBusy}
                  onClick={handleRevokeShare}
                >
                  Stop Sharing
                </button>
              </div>
            </div>
          ) : (
            <div className="share-inactive-row">
              <div>
                <strong>Share this folder publicly</strong>
                <p className="meta" style={{ margin: '2px 0 0' }}>
                  Generate a clean read-only link for classmates, teammates, or recruiters — with a 1-click &ldquo;Copy Folder to My PrepAll&rdquo; button.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm icon-btn"
                disabled={shareBusy}
                onClick={handleEnableShare}
              >
                <Share2 size={13} /> Create Public Link
              </button>
            </div>
          )}
        </section>
      )}

      {loading ? (
        <p className="loading-text">Loading...</p>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true">
            <Inbox size={26} strokeWidth={1.8} />
          </span>
          <span className="empty-state-title">
            {resources.length === 0 ? 'No resources yet' : 'No matches'}
          </span>
          <span>
            {resources.length === 0
              ? 'Clip your first note, link, snippet, image, or document card below.'
              : 'Try a different keyword or clear the active filter.'}
          </span>
        </div>
      ) : (
        <div className="resource-list">
          {filtered.map((r, i) => {
            const [TypeIcon, chip] = typeOf(r);
            const label = reviewLabel(r);
            const mode = r.status || 'study';
            const canMakeFlashcards =
              Boolean(r.fileName || r.url || r.content || r.summary) && !r.title.startsWith('Q: ');
            return (
              <div
                key={r.id}
                className={`${r.fileName ? 'resource-card has-file' : 'resource-card'}${r.pinned ? ' is-pinned' : ''}${mode === 'archived' ? ' is-archived' : ''}${openMenuId === r.id ? ' menu-open' : ''}`}
                style={{ '--i': i }}
              >
                <div className="resource-card-header">
                  <span className="type-chip" style={{ '--chip': chip }} aria-hidden="true">
                    <TypeIcon size={15} />
                  </span>
                  <span className="resource-title">{r.title}</span>
                  {r.pinned && (
                    <span className="pin-pill" title="Pinned favorite">
                      <Star size={11} className="pin-star-filled" /> Pinned
                    </span>
                  )}
                  {r.topic && (
                    <span className="badge" style={{ '--hl': highlightFor(r.topic) }}>
                      {r.topic}
                    </span>
                  )}
                  <span className={stampClass(label)}>{label}</span>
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
                      className={`status-mode-select mode-${mode}`}
                      aria-label={`Mode for ${r.title}`}
                      value={mode}
                      onChange={(e) => handleStatusChange(r, e.target.value)}
                    >
                      <option value="study">In Revise</option>
                      <option value="to_read">To Read</option>
                      <option value="reference">Reference</option>
                      <option value="archived">Archived</option>
                    </select>

                    {mode === 'study' && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm icon-btn"
                        aria-expanded={ratingOpenId === r.id}
                        onClick={() => setRatingOpenId(ratingOpenId === r.id ? null : r.id)}
                      >
                        <CheckCircle2 size={12} /> Rate recall
                      </button>
                    )}

                    {(r.fileName || r.url) && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm icon-btn"
                        disabled={summarizingId === r.id}
                        onClick={() => handleSummarize(r)}
                      >
                        <Sparkles size={12} />{' '}
                        {summarizingId === r.id ? 'Summarizing...' : r.summary ? 'Re-summarize' : 'Get summary'}
                      </button>
                    )}
                  </div>

                  <div className="more-menu-wrap">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm icon-btn"
                      aria-label={`More actions for ${r.title}`}
                      aria-expanded={openMenuId === r.id}
                      onClick={() => {
                        setFolderMenuOpen(false);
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
                          onClick={() => startEdit(r)}
                        >
                          <Pencil size={13} /> Edit
                        </button>
                        <button
                          type="button"
                          className="more-item"
                          role="menuitem"
                          onClick={() => openMovePanel(r)}
                        >
                          <FolderInput size={13} /> Move to folder
                        </button>
                        {mode !== 'study' && (
                          <button
                            type="button"
                            className="more-item"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              setRatingOpenId(r.id);
                            }}
                          >
                            <CheckCircle2 size={13} /> Rate recall
                          </button>
                        )}
                        {canMakeFlashcards && (
                          <button
                            type="button"
                            className="more-item"
                            role="menuitem"
                            disabled={flashcardBusyId === r.id}
                            onClick={() => handleMakeFlashcards(r)}
                          >
                            <Layers size={13} />{' '}
                            {flashcardBusyId === r.id ? 'Creating cards...' : 'Make flashcards'}
                          </button>
                        )}
                        <div className="more-divider" />
                        <button
                          type="button"
                          className="more-item danger"
                          role="menuitem"
                          onClick={() => handleDelete(r.id)}
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {movingId === r.id && (
                  <div className="move-row" role="group" aria-label={`Move ${r.title} to another folder`}>
                    <span className="meta">Move to:</span>
                    <select
                      className="input move-select"
                      aria-label="Destination subject"
                      value={moveSubjectId}
                      onChange={(e) => handleMoveSubjectChange(e.target.value)}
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

                {ratingOpenId === r.id && (
                  <div className="rate-row" role="group" aria-label={`Rate your recall of ${r.title}`}>
                    <span className="meta">How well did you know it?</span>
                    {RATINGS.map(([key, text, cls]) => (
                      <button
                        key={key}
                        type="button"
                        className={`btn btn-sm ${cls}`}
                        onClick={() => handleRate(r.id, key)}
                      >
                        {text}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!showForm && !showBatchLinks && (
        <button className="btn btn-primary icon-btn add-resource-btn" onClick={() => setShowForm(true)}>
          <Plus size={16} /> Add Resource
        </button>
      )}

      {showBatchLinks && (
        <form onSubmit={handleBatchImport} className="form-card form-row" style={{ marginTop: 26 }}>
          <h2 className="form-title">Tab-Dump Batch Link Import</h2>
          <p className="meta" style={{ margin: '-4px 0 4px' }}>
            Paste up to 15 public URLs (one per line). PrepAll extracts readable text, tags, and indexes them automatically.
          </p>
          <textarea
            className="textarea"
            aria-label="Batch URLs"
            placeholder={'https://developer.mozilla.org/...\nhttps://github.com/...\nhttps://...'}
            value={batchUrlsText}
            onChange={(e) => setBatchUrlsText(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="submit" className="btn btn-primary" disabled={batchBusy || !batchUrlsText.trim()}>
              {batchBusy ? 'Importing links...' : 'Import All Links'}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => { setShowBatchLinks(false); setBatchUrlsText(''); }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="form-card form-row" style={{ marginTop: 26 }}>
          <h2 className="form-title">{editingId ? 'Edit index card' : 'New index card'}</h2>
          {error && <div className="auth-error" role="alert">{error}</div>}
          <div className="form-split">
            <div>
              <span className="field-label">Card Title</span>
              <input
                className="input"
                placeholder="e.g. Docker Compose Cheat Sheet"
                aria-label="Title"
                value={form.title}
                onChange={setField('title')}
              />
            </div>
            <div>
              <span className="field-label">Topic / Tag</span>
              <input
                className="input"
                placeholder="Blank = AI suggests one from your file or link"
                aria-label="Topic"
                value={form.topic}
                onChange={setField('topic')}
              />
            </div>
          </div>
          <div>
            <span className="field-label">Notes, Markdown, or ```code``` Snippets</span>
            <textarea
              className="textarea"
              placeholder="Supports Markdown headings, lists, checkboxes (- [ ] item), and copyable ```code``` blocks..."
              aria-label="Content"
              value={form.content}
              onChange={setField('content')}
            />
          </div>
          <div className="form-split">
            <div>
              <span className="field-label">Reference URL</span>
              <input
                className="input"
                placeholder="https://... (public articles & GitHub files are auto-summarized & AI-indexed)"
                aria-label="URL"
                value={form.url}
                onChange={setField('url')}
              />
            </div>
            <div>
              <span className="field-label">Card Mode</span>
              <select
                className="input"
                aria-label="Card mode"
                value={form.status}
                onChange={setField('status')}
              >
                <option value="study">Study Card (Include in Revise deck)</option>
                <option value="to_read">To Read (Read Later · skips Revise)</option>
                <option value="reference">Reference (Cheat sheet / doc · skips Revise)</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>
          {!editingId && (
            <label className="file-input-label">
              <Paperclip size={17} />
              <span>
                {file
                  ? file.name
                  : 'Attach a file — PDF, image, docx, pptx, xlsx, txt, md, csv (up to 50MB · AI-indexed)'}
              </span>
              <input
                type="file"
                aria-label="File"
                accept={ACCEPT}
                style={{ display: 'none' }}
                onChange={(e) => setFile(e.target.files[0] || null)}
              />
            </label>
          )}
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-primary" type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : editingId ? 'Save Changes' : 'Add Resource'}
            </button>
            <button className="btn btn-ghost" type="button" onClick={closeForm}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </Shell>
  );
}
