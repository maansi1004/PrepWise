import { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Code2, Rocket, Plus, Pencil, Trash2, CheckCircle2, RotateCcw, ExternalLink,
  Search, Link2, Flame, Layers, BookMarked, X, Sparkles,
} from 'lucide-react';
import api from '../api/axios';
import Shell from '../components/Shell';
import { errorMessage } from '../lib/format';
import { highlightFor } from '../lib/theme';

const EMPTY_PROBLEM = {
  title: '',
  difficulty: 'medium',
  pattern: '',
  platformUrl: '',
  notes: '',
};

const EMPTY_PROJECT = {
  title: '',
  status: 'idea',
  techStackInput: '',
  description: '',
  resources: [],
};

const EMPTY_RES_DRAFT = { title: '', url: '', note: '' };

const PATTERN_PRESETS = [
  'Two Pointers',
  'Sliding Window',
  'Hash Map',
  'Binary Search',
  'BFS / DFS',
  'Dynamic Programming',
  'Heap / Priority Queue',
  'Trees & Tries',
];

const DIFFICULTY_META = {
  easy: { label: 'Easy', cls: 'diff-chip easy' },
  medium: { label: 'Medium', cls: 'diff-chip medium' },
  hard: { label: 'Hard', cls: 'diff-chip hard' },
};

const STAGE_META = {
  idea: { label: 'Idea', cls: 'stage-pill idea' },
  planning: { label: 'Planning', cls: 'stage-pill planning' },
  building: { label: 'Building', cls: 'stage-pill building' },
  shipped: { label: 'Shipped', cls: 'stage-pill shipped' },
};

export function problemReviewStatus(p, now = new Date()) {
  if (p.status === 'mastered') {
    return { due: false, label: 'mastered', stampCls: 'review-stamp fresh' };
  }
  if (!p.nextReviewDate) {
    return { due: true, label: 'due for 3-day review', stampCls: 'review-stamp due' };
  }
  const ms = new Date(p.nextReviewDate) - now;
  if (ms <= 0) {
    return { due: true, label: 'due for 3-day review', stampCls: 'review-stamp due' };
  }
  const days = Math.ceil(ms / 86400000);
  return {
    due: false,
    label: `3-day review in ${days} day${days === 1 ? '' : 's'}`,
    stampCls: 'review-stamp',
  };
}

export default function CodingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'projects' ? 'projects' : 'practice';
  const [tab, setTab] = useState(initialTab);

  // ---------------- Part 1: LeetCode Practice Tracker state
  const [problems, setProblems] = useState([]);
  const [problemsLoading, setProblemsLoading] = useState(true);
  const [problemSearch, setProblemSearch] = useState('');
  const [problemFilter, setProblemFilter] = useState('all'); // 'all' | 'due' | 'scheduled' | 'mastered'
  const [showProblemForm, setShowProblemForm] = useState(false);
  const [editingProblemId, setEditingProblemId] = useState(null);
  const [problemForm, setProblemForm] = useState(EMPTY_PROBLEM);
  const [problemSubmitting, setProblemSubmitting] = useState(false);
  const [problemFormError, setProblemFormError] = useState('');
  const [reviewBusyId, setReviewBusyId] = useState(null);

  // ---------------- Part 2: Project Ideas Space state
  const [projects, setProjects] = useState([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectSearch, setProjectSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('all'); // 'all' | 'idea' | 'planning' | 'building' | 'shipped'
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [projectForm, setProjectForm] = useState(EMPTY_PROJECT);
  const [draftRes, setDraftRes] = useState(EMPTY_RES_DRAFT);
  const [projectSubmitting, setProjectSubmitting] = useState(false);
  const [projectFormError, setProjectFormError] = useState('');
  const [quickResProjectId, setQuickResProjectId] = useState(null);
  const [quickRes, setQuickRes] = useState(EMPTY_RES_DRAFT);
  const [quickResBusy, setQuickResBusy] = useState(false);

  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let alive = true;
    api.get('/coding/problems')
      .then((res) => { if (alive && Array.isArray(res.data)) setProblems(res.data); })
      .catch((err) => { if (alive) setPageError(errorMessage(err, 'Could not load coding questions')); })
      .finally(() => { if (alive) setProblemsLoading(false); });

    api.get('/coding/projects')
      .then((res) => { if (alive && Array.isArray(res.data)) setProjects(res.data); })
      .catch((err) => { if (alive) setPageError(errorMessage(err, 'Could not load project ideas')); })
      .finally(() => { if (alive) setProjectsLoading(false); });

    return () => { alive = false; };
  }, []);

  const switchTab = (nextTab) => {
    setTab(nextTab);
    setPageError('');
    setNotice('');
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'projects') next.set('tab', 'projects');
    else next.delete('tab');
    setSearchParams(next, { replace: true });
  };

  // =========================================================================
  // Part 1 Handlers — LeetCode Practice Tracker (3-Day Review Loop)
  // =========================================================================

  const closeProblemForm = () => {
    setShowProblemForm(false);
    setEditingProblemId(null);
    setProblemForm(EMPTY_PROBLEM);
    setProblemFormError('');
  };

  const startEditProblem = (p) => {
    setEditingProblemId(p.id);
    setProblemForm({
      title: p.title || '',
      difficulty: p.difficulty || 'medium',
      pattern: p.pattern || '',
      platformUrl: p.platformUrl || '',
      notes: p.notes || '',
    });
    setProblemFormError('');
    setShowProblemForm(true);
  };

  const handleSaveProblem = async (e) => {
    e.preventDefault();
    if (!problemForm.title.trim()) {
      setProblemFormError('Problem title is required');
      return;
    }
    setProblemFormError('');
    setProblemSubmitting(true);
    try {
      const payload = {
        title: problemForm.title.trim(),
        difficulty: problemForm.difficulty,
        pattern: problemForm.pattern.trim(),
        platformUrl: problemForm.platformUrl.trim(),
        notes: problemForm.notes.trim(),
      };
      if (editingProblemId) {
        const res = await api.patch(`/coding/problems/${editingProblemId}`, payload);
        setProblems((list) => list.map((x) => (x.id === editingProblemId ? res.data : x)));
        setNotice(`Updated "${res.data.title}".`);
      } else {
        const res = await api.post('/coding/problems', payload);
        setProblems((list) => [res.data, ...list]);
        setNotice(`Logged "${res.data.title}" — scheduled for review in 3 days.`);
      }
      closeProblemForm();
    } catch (err) {
      setProblemFormError(errorMessage(err, 'Could not save coding question'));
    } finally {
      setProblemSubmitting(false);
    }
  };

  const handleReviewProblem = async (p, action) => {
    setReviewBusyId(p.id);
    setPageError('');
    try {
      const res = await api.post(`/coding/problems/${p.id}/review`, { action });
      setProblems((list) => list.map((x) => (x.id === p.id ? res.data : x)));
      setNotice(
        action === 'mastered'
          ? `Marked "${p.title}" as Mastered!`
          : `Scheduled "${p.title}" for another 3-day review check-in.`,
      );
    } catch (err) {
      setPageError(errorMessage(err, 'Could not update review schedule'));
    } finally {
      setReviewBusyId(null);
    }
  };

  const handleDeleteProblem = async (id) => {
    if (!window.confirm('Delete this coding question record?')) return;
    try {
      await api.delete(`/coding/problems/${id}`);
      setProblems((list) => list.filter((x) => x.id !== id));
    } catch (err) {
      setPageError(errorMessage(err, 'Could not delete coding question'));
    }
  };

  const problemStats = useMemo(() => {
    let due = 0;
    let mastered = 0;
    let easy = 0;
    let medium = 0;
    let hard = 0;
    for (const p of problems) {
      const st = problemReviewStatus(p);
      if (st.due) due += 1;
      if (p.status === 'mastered') mastered += 1;
      if (p.difficulty === 'easy') easy += 1;
      else if (p.difficulty === 'hard') hard += 1;
      else medium += 1;
    }
    return { due, mastered, easy, medium, hard };
  }, [problems]);

  const filteredProblems = useMemo(() => {
    const q = problemSearch.trim().toLowerCase();
    return problems.filter((p) => {
      const st = problemReviewStatus(p);
      if (problemFilter === 'due' && !st.due) return false;
      if (problemFilter === 'scheduled' && (p.status === 'mastered' || st.due)) return false;
      if (problemFilter === 'mastered' && p.status !== 'mastered') return false;
      if (!q) return true;
      return (
        p.title?.toLowerCase().includes(q) ||
        p.pattern?.toLowerCase().includes(q) ||
        p.notes?.toLowerCase().includes(q)
      );
    });
  }, [problems, problemSearch, problemFilter]);

  // =========================================================================
  // Part 2 Handlers — Project Ideas Space & Attached Resources
  // =========================================================================

  const closeProjectForm = () => {
    setShowProjectForm(false);
    setEditingProjectId(null);
    setProjectForm(EMPTY_PROJECT);
    setDraftRes(EMPTY_RES_DRAFT);
    setProjectFormError('');
  };

  const startEditProject = (proj) => {
    setEditingProjectId(proj.id);
    setProjectForm({
      title: proj.title || '',
      status: proj.status || 'idea',
      techStackInput: Array.isArray(proj.techStack) ? proj.techStack.join(', ') : '',
      description: proj.description || '',
      resources: Array.isArray(proj.resources) ? proj.resources : [],
    });
    setDraftRes(EMPTY_RES_DRAFT);
    setProjectFormError('');
    setShowProjectForm(true);
  };

  const addResourceToDraft = () => {
    if (!draftRes.title.trim()) {
      setProjectFormError('Enter a resource label before adding it');
      return;
    }
    setProjectFormError('');
    setProjectForm((f) => ({
      ...f,
      resources: [
        ...f.resources,
        {
          id: `draft-${Date.now()}-${f.resources.length}`,
          title: draftRes.title.trim(),
          url: draftRes.url.trim(),
          note: draftRes.note.trim(),
        },
      ],
    }));
    setDraftRes(EMPTY_RES_DRAFT);
  };

  const removeDraftResource = (resId) => {
    setProjectForm((f) => ({
      ...f,
      resources: f.resources.filter((r) => r.id !== resId),
    }));
  };

  const handleSaveProject = async (e) => {
    e.preventDefault();
    if (!projectForm.title.trim()) {
      setProjectFormError('Project title is required');
      return;
    }
    setProjectFormError('');
    setProjectSubmitting(true);

    // If the user typed a pending resource in the sub-inputs without clicking "+ Add resource", include it automatically!
    const finalResources = draftRes.title.trim()
      ? [
          ...projectForm.resources,
          { title: draftRes.title.trim(), url: draftRes.url.trim(), note: draftRes.note.trim() },
        ]
      : projectForm.resources;

    try {
      const payload = {
        title: projectForm.title.trim(),
        status: projectForm.status,
        techStack: projectForm.techStackInput,
        description: projectForm.description.trim(),
        resources: finalResources,
      };
      if (editingProjectId) {
        const res = await api.patch(`/coding/projects/${editingProjectId}`, payload);
        setProjects((list) => list.map((x) => (x.id === editingProjectId ? res.data : x)));
        setNotice(`Updated project "${res.data.title}".`);
      } else {
        const res = await api.post('/coding/projects', payload);
        setProjects((list) => [res.data, ...list]);
        setNotice(`Saved project idea "${res.data.title}".`);
      }
      closeProjectForm();
    } catch (err) {
      setProjectFormError(errorMessage(err, 'Could not save project idea'));
    } finally {
      setProjectSubmitting(false);
    }
  };

  const handleProjectStatusChange = async (proj, nextStatus) => {
    try {
      const res = await api.patch(`/coding/projects/${proj.id}`, { status: nextStatus });
      setProjects((list) => list.map((x) => (x.id === proj.id ? res.data : x)));
    } catch (err) {
      setPageError(errorMessage(err, 'Could not update project stage'));
    }
  };

  const handleQuickAddResource = async (e, proj) => {
    e.preventDefault();
    if (!quickRes.title.trim()) return;
    setQuickResBusy(true);
    setPageError('');
    try {
      const current = Array.isArray(proj.resources) ? proj.resources : [];
      const updatedList = [
        ...current,
        { title: quickRes.title.trim(), url: quickRes.url.trim(), note: quickRes.note.trim() },
      ];
      const res = await api.patch(`/coding/projects/${proj.id}`, { resources: updatedList });
      setProjects((list) => list.map((x) => (x.id === proj.id ? res.data : x)));
      setQuickRes(EMPTY_RES_DRAFT);
      setQuickResProjectId(null);
    } catch (err) {
      setPageError(errorMessage(err, 'Could not attach resource to project'));
    } finally {
      setQuickResBusy(false);
    }
  };

  const handleRemoveProjectResource = async (proj, resId) => {
    try {
      const current = Array.isArray(proj.resources) ? proj.resources : [];
      const updatedList = current.filter((r) => r.id !== resId);
      const res = await api.patch(`/coding/projects/${proj.id}`, { resources: updatedList });
      setProjects((list) => list.map((x) => (x.id === proj.id ? res.data : x)));
    } catch (err) {
      setPageError(errorMessage(err, 'Could not remove resource'));
    }
  };

  const handleDeleteProject = async (id) => {
    if (!window.confirm('Delete this project idea and its saved resources?')) return;
    try {
      await api.delete(`/coding/projects/${id}`);
      setProjects((list) => list.filter((x) => x.id !== id));
    } catch (err) {
      setPageError(errorMessage(err, 'Could not delete project idea'));
    }
  };

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    return projects.filter((proj) => {
      if (stageFilter !== 'all' && proj.status !== stageFilter) return false;
      if (!q) return true;
      const stackText = Array.isArray(proj.techStack) ? proj.techStack.join(' ').toLowerCase() : '';
      return (
        proj.title?.toLowerCase().includes(q) ||
        proj.description?.toLowerCase().includes(q) ||
        stackText.includes(q)
      );
    });
  }, [projects, projectSearch, stageFilter]);

  return (
    <Shell backTo="/dashboard" backLabel="Subjects" folio="Coding · Practice & Builds">
      <header className="page-header">
        <h1 className="page-title">Coding Hub</h1>
        <p className="page-subtitle">
          Track LeetCode &amp; DSA problems on an automatic 3-day review cycle, and keep a living blueprint of project ideas and resources to build.
        </p>
      </header>

      <div className="prep-controls">
        <div className="segmented" role="tablist" aria-label="Coding section">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'practice'}
            className={tab === 'practice' ? 'active' : ''}
            onClick={() => switchTab('practice')}
          >
            <Code2 size={15} /> LeetCode Practice
            {problemStats.due > 0 && (
              <span className="tab-due-dot" aria-label={`${problemStats.due} due for 3-day review`}>
                {problemStats.due}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'projects'}
            className={tab === 'projects' ? 'active' : ''}
            onClick={() => switchTab('projects')}
          >
            <Rocket size={15} /> Project Ideas
          </button>
        </div>

        {tab === 'practice' ? (
          !showProblemForm && (
            <button
              type="button"
              className="btn btn-primary icon-btn"
              onClick={() => setShowProblemForm(true)}
            >
              <Plus size={16} /> Log Question
            </button>
          )
        ) : (
          !showProjectForm && (
            <button
              type="button"
              className="btn btn-primary icon-btn"
              onClick={() => setShowProjectForm(true)}
            >
              <Plus size={16} /> New Project Idea
            </button>
          )
        )}
      </div>

      {pageError && <div className="alert" role="alert">{pageError}</div>}
      {notice && <div className="auth-notice" role="status">{notice}</div>}

      {/* ===================================================================
          PART 1: LEETCODE & DSA PRACTICE TRACKER (3-DAY REVIEW LOOP)
         =================================================================== */}
      {tab === 'practice' && (
        <div className="coding-pane">
          <div className="stats coding-stats">
            <div className="stat" style={{ '--note': 'var(--note-blue)', '--tilt': '-0.7deg', '--i': 0 }}>
              <div className="stat-top">
                <span className="stat-value">{problemsLoading ? '–' : problems.length}</span>
                <span className="stat-icon-wrap" aria-hidden="true"><Code2 size={18} /></span>
              </div>
              <div>
                <span className="stat-label">Questions logged</span>
                <span className="stat-cta">
                  {problemsStatsLine(problemStats)}
                </span>
              </div>
            </div>

            <button
              type="button"
              className="stat stat-button"
              style={{ '--note': 'var(--note-pink)', '--tilt': '0.7deg', '--i': 1 }}
              onClick={() => setProblemFilter((f) => (f === 'due' ? 'all' : 'due'))}
            >
              <div className="stat-top">
                <span className="stat-value">{problemsLoading ? '–' : problemStats.due}</span>
                <span className="stat-icon-wrap" aria-hidden="true"><Flame size={18} /></span>
              </div>
              <div>
                <span className="stat-label">Due after 3 days</span>
                <span className="stat-cta">
                  {problemFilter === 'due' ? 'Showing due · Show all →' : 'Filter due reviews →'}
                </span>
              </div>
            </button>

            <div className="stat" style={{ '--note': 'var(--note-green)', '--tilt': '-0.4deg', '--i': 2 }}>
              <div className="stat-top">
                <span className="stat-value">{problemsLoading ? '–' : problemStats.mastered}</span>
                <span className="stat-icon-wrap" aria-hidden="true"><CheckCircle2 size={18} /></span>
              </div>
              <div>
                <span className="stat-label">Mastered cold</span>
                <span className="stat-cta">Solved &amp; verified</span>
              </div>
            </div>
          </div>

          {showProblemForm && (
            <form onSubmit={handleSaveProblem} className="form-card form-row coding-form-card">
              <div className="coding-form-head">
                <h2 className="form-title">
                  {editingProblemId ? 'Edit coding question' : 'Log coding question (3-day review)'}
                </h2>
                <span className="coding-schedule-hint">
                  <Sparkles size={13} /> Auto-scheduled for review in 3 days
                </span>
              </div>
              {problemFormError && <div className="auth-error" role="alert">{problemFormError}</div>}

              <div className="coding-form-grid">
                <div>
                  <span className="field-label">Question Title / #</span>
                  <input
                    className="input"
                    placeholder="e.g. LC 146 · LRU Cache"
                    aria-label="Question title"
                    value={problemForm.title}
                    onChange={(e) => setProblemForm((f) => ({ ...f, title: e.target.value }))}
                  />
                </div>
                <div>
                  <span className="field-label">Difficulty</span>
                  <select
                    className="input"
                    aria-label="Difficulty"
                    value={problemForm.difficulty}
                    onChange={(e) => setProblemForm((f) => ({ ...f, difficulty: e.target.value }))}
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
              </div>

              <div className="form-split">
                <div>
                  <span className="field-label">Pattern / Topic</span>
                  <input
                    className="input"
                    placeholder="e.g. Sliding Window, Graph BFS, Monotonic Stack"
                    aria-label="Pattern"
                    value={problemForm.pattern}
                    onChange={(e) => setProblemForm((f) => ({ ...f, pattern: e.target.value }))}
                  />
                </div>
                <div>
                  <span className="field-label">Problem Link (optional)</span>
                  <input
                    className="input"
                    placeholder="https://leetcode.com/problems/..."
                    aria-label="Question URL"
                    value={problemForm.platformUrl}
                    onChange={(e) => setProblemForm((f) => ({ ...f, platformUrl: e.target.value }))}
                  />
                </div>
              </div>

              <div className="preset-row coding-presets">
                {PATTERN_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="preset-chip"
                    onClick={() => setProblemForm((f) => ({ ...f, pattern: preset }))}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div>
                <span className="field-label">Approach &amp; 3-Day Review Note</span>
                <textarea
                  className="textarea"
                  placeholder="Key intuition, time/space complexity, invariant, or the edge case that tripped you up..."
                  aria-label="Question notes"
                  value={problemForm.notes}
                  onChange={(e) => setProblemForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btn btn-primary" type="submit" disabled={problemSubmitting}>
                  {problemSubmitting
                    ? 'Saving...'
                    : editingProblemId
                      ? 'Save Changes'
                      : 'Save & Schedule 3-Day Review'}
                </button>
                <button className="btn btn-ghost" type="button" onClick={closeProblemForm}>
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="toolbar-row">
            <div className="search-box">
              <Search size={17} className="search-icon" />
              <input
                className="input"
                placeholder="Filter questions by title, pattern, or notes..."
                aria-label="Filter coding questions"
                value={problemSearch}
                onChange={(e) => setProblemSearch(e.target.value)}
              />
            </div>
            <div className="coding-filter-pills" role="group" aria-label="Filter by review status">
              {[
                ['all', `All (${problems.length})`],
                ['due', `Due (${problemStats.due})`],
                ['scheduled', 'Upcoming'],
                ['mastered', `Mastered (${problemStats.mastered})`],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`marked-filter-chip${problemFilter === key ? ' active' : ''}${key === 'due' && problemStats.due > 0 && problemFilter !== key ? ' has-marked' : ''}`}
                  aria-pressed={problemFilter === key}
                  onClick={() => setProblemFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {problemsLoading ? (
            <p className="loading-text">Loading...</p>
          ) : filteredProblems.length === 0 ? (
            <div className="empty-state">
              <span className="empty-state-icon" aria-hidden="true">
                <Code2 size={26} strokeWidth={1.8} />
              </span>
              <span className="empty-state-title">
                {problems.length === 0 ? 'No coding questions logged yet' : 'No matching questions'}
              </span>
              <span>
                {problems.length === 0
                  ? 'Log your first LeetCode or DSA question above — PrepAll will remind you to review your note after 3 days.'
                  : 'Try another keyword or switch the review status filter.'}
              </span>
            </div>
          ) : (
            <div className="resource-list">
              {filteredProblems.map((p, i) => {
                const diff = DIFFICULTY_META[p.difficulty] || DIFFICULTY_META.medium;
                const rev = problemReviewStatus(p);
                return (
                  <div key={p.id} className="resource-card coding-card" style={{ '--i': i }}>
                    <div className="resource-card-header">
                      <span className={diff.cls}>{diff.label}</span>
                      <span className="resource-title">{p.title}</span>
                      {p.pattern && (
                        <span className="badge" style={{ '--hl': highlightFor(p.pattern) }}>
                          {p.pattern}
                        </span>
                      )}
                      <span className={rev.stampCls}>{rev.label}</span>
                    </div>

                    {p.notes && <p className="resource-content coding-notes-box">{p.notes}</p>}

                    <div className="coding-meta-row">
                      {p.platformUrl && (
                        <a
                          href={p.platformUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="resource-link"
                        >
                          <ExternalLink size={13} /> Open problem
                        </a>
                      )}
                      <span className="meta">
                        {p.reviewCount > 0
                          ? `Reviewed ${p.reviewCount}×`
                          : 'First 3-day review cycle'}
                      </span>
                    </div>

                    <div className="action-row">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm icon-btn"
                        disabled={reviewBusyId === p.id}
                        onClick={() => handleReviewProblem(p, 'again')}
                      >
                        <RotateCcw size={12} /> Review again in 3d
                      </button>
                      {p.status !== 'mastered' && (
                        <button
                          type="button"
                          className="btn btn-sm rate-good icon-btn"
                          disabled={reviewBusyId === p.id}
                          onClick={() => handleReviewProblem(p, 'mastered')}
                        >
                          <CheckCircle2 size={12} /> Mark mastered
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm icon-btn"
                        onClick={() => startEditProblem(p)}
                      >
                        <Pencil size={12} /> Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm icon-btn"
                        onClick={() => handleDeleteProblem(p.id)}
                      >
                        <Trash2 size={12} /> Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================
          PART 2: PROJECT IDEAS SPACE & RELATED BUILD RESOURCES
         =================================================================== */}
      {tab === 'projects' && (
        <div className="coding-pane">
          {showProjectForm && (
            <form onSubmit={handleSaveProject} className="form-card form-row coding-form-card">
              <h2 className="form-title">
                {editingProjectId ? 'Edit project blueprint' : 'New project idea'}
              </h2>
              {projectFormError && <div className="auth-error" role="alert">{projectFormError}</div>}

              <div className="coding-form-grid">
                <div>
                  <span className="field-label">Project Title</span>
                  <input
                    className="input"
                    placeholder="e.g. Distributed Rate Limiter & Live Metrics Dashboard"
                    aria-label="Project title"
                    value={projectForm.title}
                    onChange={(e) => setProjectForm((f) => ({ ...f, title: e.target.value }))}
                  />
                </div>
                <div>
                  <span className="field-label">Stage</span>
                  <select
                    className="input"
                    aria-label="Project stage"
                    value={projectForm.status}
                    onChange={(e) => setProjectForm((f) => ({ ...f, status: e.target.value }))}
                  >
                    <option value="idea">Idea</option>
                    <option value="planning">Planning</option>
                    <option value="building">Building</option>
                    <option value="shipped">Shipped</option>
                  </select>
                </div>
              </div>

              <div>
                <span className="field-label">Tech Stack (comma-separated)</span>
                <input
                  className="input"
                  placeholder="e.g. React, Node.js, PostgreSQL, Redis, Docker"
                  aria-label="Tech stack"
                  value={projectForm.techStackInput}
                  onChange={(e) => setProjectForm((f) => ({ ...f, techStackInput: e.target.value }))}
                />
              </div>

              <div>
                <span className="field-label">Idea Overview, Features &amp; Architecture</span>
                <textarea
                  className="textarea"
                  placeholder="Problem statement, MVP features, system design highlights, and why this project stands out..."
                  aria-label="Project description"
                  value={projectForm.description}
                  onChange={(e) => setProjectForm((f) => ({ ...f, description: e.target.value }))}
                />
              </div>

              <div className="project-res-builder">
                <span className="field-label">Related Resources (Docs, Repos, Tutorials, RFCs)</span>
                {projectForm.resources.length > 0 && (
                  <div className="project-res-list" style={{ marginBottom: 10 }}>
                    {projectForm.resources.map((r) => (
                      <div key={r.id} className="project-res-item">
                        <BookMarked size={14} className="project-res-icon" />
                        <div className="project-res-body">
                          <span className="project-res-title">{r.title}</span>
                          {r.url && <span className="meta">{r.url}</span>}
                          {r.note && <span className="project-res-note">{r.note}</span>}
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          aria-label={`Remove resource "${r.title}"`}
                          onClick={() => removeDraftResource(r.id)}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="project-res-inputs">
                  <input
                    className="input"
                    placeholder="Resource title (e.g. Stripe Webhook Docs)"
                    aria-label="Draft resource title"
                    value={draftRes.title}
                    onChange={(e) => setDraftRes((d) => ({ ...d, title: e.target.value }))}
                  />
                  <input
                    className="input"
                    placeholder="https://... (optional)"
                    aria-label="Draft resource URL"
                    value={draftRes.url}
                    onChange={(e) => setDraftRes((d) => ({ ...d, url: e.target.value }))}
                  />
                  <input
                    className="input"
                    placeholder="Short note (optional)"
                    aria-label="Draft resource note"
                    value={draftRes.note}
                    onChange={(e) => setDraftRes((d) => ({ ...d, note: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm icon-btn"
                    onClick={addResourceToDraft}
                  >
                    <Plus size={14} /> Add Link
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btn btn-primary" type="submit" disabled={projectSubmitting}>
                  {projectSubmitting ? 'Saving...' : editingProjectId ? 'Save Changes' : 'Save Project Idea'}
                </button>
                <button className="btn btn-ghost" type="button" onClick={closeProjectForm}>
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="toolbar-row">
            <div className="search-box">
              <Search size={17} className="search-icon" />
              <input
                className="input"
                placeholder="Search project ideas, features, or tech stack..."
                aria-label="Filter project ideas"
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
              />
            </div>
            <div className="coding-filter-pills" role="group" aria-label="Filter by project stage">
              {[
                ['all', `All (${projects.length})`],
                ['idea', 'Idea'],
                ['planning', 'Planning'],
                ['building', 'Building'],
                ['shipped', 'Shipped'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`marked-filter-chip${stageFilter === key ? ' active' : ''}`}
                  aria-pressed={stageFilter === key}
                  onClick={() => setStageFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {projectsLoading ? (
            <p className="loading-text">Loading...</p>
          ) : filteredProjects.length === 0 ? (
            <div className="empty-state">
              <span className="empty-state-icon" aria-hidden="true">
                <Rocket size={26} strokeWidth={1.8} />
              </span>
              <span className="empty-state-title">
                {projects.length === 0 ? 'No project ideas saved yet' : 'No matching projects'}
              </span>
              <span>
                {projects.length === 0
                  ? 'Capture side-project ideas, architecture notes, tech stacks, and reference links you want to build.'
                  : 'Try another search term or stage filter.'}
              </span>
            </div>
          ) : (
            <div className="resource-list">
              {filteredProjects.map((proj, i) => {
                const stage = STAGE_META[proj.status] || STAGE_META.idea;
                const stack = Array.isArray(proj.techStack) ? proj.techStack : [];
                const resList = Array.isArray(proj.resources) ? proj.resources : [];
                return (
                  <div key={proj.id} className="resource-card project-card" style={{ '--i': i }}>
                    <div className="resource-card-header">
                      <span className="type-chip" style={{ '--chip': 'var(--note-lilac)' }} aria-hidden="true">
                        <Layers size={15} />
                      </span>
                      <span className="resource-title">{proj.title}</span>
                      <select
                        className={`stage-select ${stage.cls}`}
                        aria-label={`Stage for ${proj.title}`}
                        value={proj.status || 'idea'}
                        onChange={(e) => handleProjectStatusChange(proj, e.target.value)}
                      >
                        <option value="idea">Idea</option>
                        <option value="planning">Planning</option>
                        <option value="building">Building</option>
                        <option value="shipped">Shipped</option>
                      </select>
                    </div>

                    {stack.length > 0 && (
                      <div className="tech-stack-row">
                        {stack.map((tag) => (
                          <span key={tag} className="tech-chip">{tag}</span>
                        ))}
                      </div>
                    )}

                    {proj.description && (
                      <p className="resource-content">{proj.description}</p>
                    )}

                    <div className="project-resources-box">
                      <div className="project-resources-head">
                        <span className="project-resources-label">
                          <Link2 size={13} /> Related Resources ({resList.length})
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm icon-btn"
                          onClick={() => {
                            setQuickResProjectId(quickResProjectId === proj.id ? null : proj.id);
                            setQuickRes(EMPTY_RES_DRAFT);
                          }}
                        >
                          <Plus size={12} /> Add Resource
                        </button>
                      </div>

                      {resList.length > 0 ? (
                        <div className="project-res-list">
                          {resList.map((r) => (
                            <div key={r.id || r.title} className="project-res-item">
                              <BookMarked size={14} className="project-res-icon" />
                              <div className="project-res-body">
                                {r.url ? (
                                  <a
                                    href={r.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="project-res-link"
                                  >
                                    {r.title} <ExternalLink size={11} />
                                  </a>
                                ) : (
                                  <span className="project-res-title">{r.title}</span>
                                )}
                                {r.note && <span className="project-res-note">{r.note}</span>}
                              </div>
                              {r.id && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm project-res-remove"
                                  aria-label={`Remove "${r.title}"`}
                                  onClick={() => handleRemoveProjectResource(proj, r.id)}
                                >
                                  <X size={13} />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="meta" style={{ margin: '4px 0 0' }}>
                          No links or reference notes clipped yet.
                        </p>
                      )}

                      {quickResProjectId === proj.id && (
                        <form
                          onSubmit={(e) => handleQuickAddResource(e, proj)}
                          className="project-res-inputs quick-res-form"
                        >
                          <input
                            className="input"
                            placeholder="Resource title (required)"
                            aria-label={`New resource title for ${proj.title}`}
                            value={quickRes.title}
                            onChange={(e) => setQuickRes((d) => ({ ...d, title: e.target.value }))}
                          />
                          <input
                            className="input"
                            placeholder="https://... (optional)"
                            aria-label={`New resource URL for ${proj.title}`}
                            value={quickRes.url}
                            onChange={(e) => setQuickRes((d) => ({ ...d, url: e.target.value }))}
                          />
                          <input
                            className="input"
                            placeholder="Note (optional)"
                            aria-label={`New resource note for ${proj.title}`}
                            value={quickRes.note}
                            onChange={(e) => setQuickRes((d) => ({ ...d, note: e.target.value }))}
                          />
                          <button
                            type="submit"
                            className="btn btn-primary btn-sm"
                            disabled={quickResBusy}
                          >
                            {quickResBusy ? 'Adding...' : 'Save'}
                          </button>
                        </form>
                      )}
                    </div>

                    <div className="action-row">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm icon-btn"
                        onClick={() => startEditProject(proj)}
                      >
                        <Pencil size={12} /> Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm icon-btn"
                        onClick={() => handleDeleteProject(proj.id)}
                      >
                        <Trash2 size={12} /> Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Shell>
  );
}

function problemsStatsLine({ easy, medium, hard }) {
  return `${easy} Easy · ${medium} Med · ${hard} Hard`;
}
