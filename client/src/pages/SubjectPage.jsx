import { useState, useEffect, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Plus, Pencil, Trash2, FolderOpen, Folder, Brain } from 'lucide-react';
import api from '../api/axios';
import Shell from '../components/Shell';
import { errorMessage } from '../lib/format';
import { folderColor } from '../lib/theme';

const CATEGORY_PRESETS = ['Notes', 'PDFs', 'Links', 'Practice Questions'];

export default function SubjectPage() {
  const { subjectId } = useParams();
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    api.get(`/subjects/${subjectId}/categories`)
      .then((res) => setCategories(res.data))
      .catch((err) => setError(errorMessage(err, 'Could not load categories')))
      .finally(() => setLoading(false));
  }, [subjectId]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const res = await api.post(`/subjects/${subjectId}/categories`, { name: newName });
      setCategories((c) => [...c, res.data]);
      setNewName('');
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'Could not create category'));
    }
  };

  const saveEdit = async (id) => {
    if (!editName.trim()) return;
    try {
      const res = await api.patch(`/subjects/${subjectId}/categories/${id}`, { name: editName });
      setCategories((c) => c.map((x) => (x.id === id ? res.data : x)));
      setEditingId(null);
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'Could not rename category'));
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this category and its resources?')) return;
    try {
      await api.delete(`/subjects/${subjectId}/categories/${id}`);
      setCategories((c) => c.filter((x) => x.id !== id));
    } catch (err) {
      setError(errorMessage(err, 'Could not delete category'));
    }
  };

  const pickPreset = (preset) => {
    setNewName(preset);
    inputRef.current?.focus();
  };

  return (
    <Shell backTo="/dashboard" backLabel="Subjects" folio="Subject · Divider Folders">
      <header className="page-header prep-header">
        <div>
          <h1 className="page-title">Categories</h1>
          <p className="page-subtitle">
            Group resources into tabbed divider folders by topic or format — notes, PDFs, links, or problem sets.
          </p>
        </div>
        {!loading && categories.length > 0 && (
          <Link to={`/prep?mode=quiz&subjectId=${subjectId}`} className="btn btn-ghost btn-sm icon-btn">
            <Brain size={14} /> Quiz this subject
          </Link>
        )}
      </header>

      {error && <div className="alert" role="alert">{error}</div>}

      <form onSubmit={handleCreate} className="form-inline" style={{ marginBottom: 30 }}>
        <input
          ref={inputRef}
          className="input"
          placeholder="New category, e.g. Graphs, PDFs, Important Links"
          aria-label="New category name"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
        />
        <button className="btn btn-primary icon-btn" type="submit">
          <Plus size={16} /> Add
        </button>
      </form>

      {loading ? (
        <p className="loading-text">Loading...</p>
      ) : categories.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true">
            <FolderOpen size={26} strokeWidth={1.8} />
          </span>
          <span className="empty-state-title">Empty folder drawer</span>
          <span>No categories yet — add one above or pick a divider label below.</span>
          <div className="preset-row">
            {CATEGORY_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className="preset-chip"
                onClick={() => pickPreset(preset)}
              >
                + {preset}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="category-list">
          {categories.map((c, i) => (
            <div key={c.id} className="category-row" style={{ '--folder': folderColor(i), '--i': i }}>
              {editingId === c.id ? (
                <div className="category-edit">
                  <input
                    className="input"
                    aria-label="Category name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    autoFocus
                  />
                  <button className="btn btn-primary btn-sm" onClick={() => saveEdit(c.id)}>Save</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setEditingId(null)}>Cancel</button>
                </div>
              ) : (
                <>
                  <Link to={`/categories/${c.id}`} className="category-pill">
                    <Folder size={21} aria-hidden="true" />
                    {c.name}
                  </Link>
                  <div className="category-actions">
                    <button
                      className="btn btn-ghost btn-sm icon-btn"
                      onClick={() => { setEditingId(c.id); setEditName(c.name); }}
                    >
                      <Pencil size={12} /> Rename
                    </button>
                    <button
                      className="btn btn-danger btn-sm icon-btn"
                      onClick={() => handleDelete(c.id)}
                    >
                      <Trash2 size={12} /> Delete
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}
