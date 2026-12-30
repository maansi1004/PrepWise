import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Brain, MessageSquareText, Sparkles, Send, HelpCircle, CheckCircle2, AlertCircle,
  FolderOpen, Lightbulb, RotateCcw, X,
} from 'lucide-react';
import api from '../api/axios';
import Shell from '../components/Shell';
import { errorMessage } from '../lib/format';
import { highlightFor } from '../lib/theme';

const STARTER_QUESTIONS = [
  'Summarize the key concepts and trade-offs in my notes.',
  'What time and space complexities should I remember?',
  'Which edge cases or failure modes appear in these topics?',
];

const DIFFICULTIES = [
  ['mixed', 'Mixed Interview'],
  ['fundamentals', 'Fundamentals'],
  ['deep-dive', 'Deep Dive & Trade-offs'],
];

function verdictStampClass(verdict) {
  if (verdict === 'Strong') return 'review-stamp fresh';
  if (verdict === 'Needs Polish') return 'review-stamp due';
  return 'review-stamp';
}

export default function InterviewPrepPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialMode = searchParams.get('mode') === 'quiz' ? 'quiz' : 'chat';

  const [tab, setTab] = useState(initialMode);
  const [subjects, setSubjects] = useState([]);
  const [categories, setCategories] = useState([]);
  const [subjectId, setSubjectId] = useState(searchParams.get('subjectId') || '');
  const [categoryId, setCategoryId] = useState(searchParams.get('categoryId') || '');
  const [usage, setUsage] = useState(null);

  // RAG Chat state
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [asking, setAsking] = useState(false);
  const [chatError, setChatError] = useState('');
  const [failedQuestion, setFailedQuestion] = useState('');

  // Mock Interview Quiz state
  const [difficulty, setDifficulty] = useState('mixed');
  const [quizCount, setQuizCount] = useState(4);
  const [questions, setQuestions] = useState([]);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [quizError, setQuizError] = useState('');
  const [answers, setAnswers] = useState({});
  const [hintsOpen, setHintsOpen] = useState({});
  const [evaluations, setEvaluations] = useState({});
  const [gradingId, setGradingId] = useState(null);

  const refreshUsage = () => {
    api.get('/ai/usage')
      .then((res) => setUsage(res.data))
      .catch(() => {});
  };

  useEffect(() => {
    api.get('/subjects')
      .then((res) => (Array.isArray(res.data) ? setSubjects(res.data) : []))
      .catch(() => {});
    refreshUsage();
  }, []);

  useEffect(() => {
    if (!subjectId) {
      setCategories([]);
      return;
    }
    api.get(`/subjects/${subjectId}/categories`)
      .then((res) => (Array.isArray(res.data) ? setCategories(res.data) : []))
      .catch(() => setCategories([]));
  }, [subjectId]);

  const handleSubjectChange = (nextSubId) => {
    setSubjectId(nextSubId);
    setCategoryId('');
    const next = new URLSearchParams(searchParams);
    if (nextSubId) next.set('subjectId', nextSubId);
    else next.delete('subjectId');
    next.delete('categoryId');
    setSearchParams(next, { replace: true });
  };

  const handleCategoryChange = (nextCatId) => {
    setCategoryId(nextCatId);
    const next = new URLSearchParams(searchParams);
    if (nextCatId) next.set('categoryId', nextCatId);
    else next.delete('categoryId');
    setSearchParams(next, { replace: true });
  };

  const clearDirectFolderScope = () => {
    setCategoryId('');
    const next = new URLSearchParams(searchParams);
    next.delete('categoryId');
    setSearchParams(next, { replace: true });
  };

  const switchTab = (nextTab) => {
    setTab(nextTab);
    const next = new URLSearchParams(searchParams);
    next.set('mode', nextTab);
    setSearchParams(next, { replace: true });
  };

  const askQuestion = async (rawQ) => {
    const q = (rawQ ?? question).trim();
    if (!q || asking) return;

    const history = messages.slice(-6).map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, { role: 'user', content: q }]);
    setQuestion('');
    setChatError('');
    setFailedQuestion('');
    setAsking(true);

    try {
      const payload = { question: q, history };
      if (subjectId) payload.subjectId = subjectId;
      if (categoryId) payload.categoryId = categoryId;

      const { data } = await api.post('/ai/chat', payload);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: data.answer,
          sources: data.sources || [],
          followUps: data.followUps || [],
        },
      ]);
      refreshUsage();
    } catch (err) {
      // Roll back the unanswered user bubble back into the input box so retrying is 1 click.
      setMessages((prev) => prev.slice(0, -1));
      setQuestion(q);
      setFailedQuestion(q);
      setChatError(errorMessage(err, 'Could not answer from your notebook'));
    } finally {
      setAsking(false);
    }
  };

  const handleChatSubmit = (e) => {
    e.preventDefault();
    askQuestion();
  };

  const handleGenerateQuiz = async (e) => {
    e?.preventDefault();
    setGeneratingQuiz(true);
    setQuizError('');
    try {
      const payload = { count: Number(quizCount), difficulty };
      if (subjectId) payload.subjectId = subjectId;
      if (categoryId) payload.categoryId = categoryId;

      const { data } = await api.post('/ai/quiz', payload);
      setQuestions(data.questions || []);
      setAnswers({});
      setHintsOpen({});
      setEvaluations({});
      refreshUsage();
    } catch (err) {
      setQuizError(errorMessage(err, 'Could not generate mock interview questions'));
    } finally {
      setGeneratingQuiz(false);
    }
  };

  const handleEvaluate = async (q) => {
    const candidateAnswer = (answers[q.id] || '').trim();
    if (!candidateAnswer) return;

    setGradingId(q.id);
    setQuizError('');
    try {
      const { data } = await api.post('/ai/quiz/evaluate', {
        question: q.question,
        answer: candidateAnswer,
        keyPoints: q.keyPoints || [],
        topic: q.topic || '',
      });
      setEvaluations((prev) => ({ ...prev, [q.id]: data }));
      refreshUsage();
    } catch (err) {
      setQuizError(errorMessage(err, 'Could not evaluate your answer'));
    } finally {
      setGradingId(null);
    }
  };

  return (
    <Shell folio="AI Studio · Ask & Practice">
      <header className="page-header prep-header">
        <div>
          <h1 className="page-title">Interview Prep</h1>
          <p className="page-subtitle">
            Ask grounded questions across your own notes or run a calibrated AI mock interview with rubric feedback.
          </p>
        </div>
        {usage && (
          <div className="quota-pill" title="Resets daily at midnight UTC">
            <Sparkles size={13} />
            <span>{usage.used} / {usage.limit} AI calls today</span>
          </div>
        )}
      </header>

      <div className="prep-controls">
        <div className="segmented" role="tablist" aria-label="Prep mode">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'chat'}
            className={tab === 'chat' ? 'active' : ''}
            onClick={() => switchTab('chat')}
          >
            <MessageSquareText size={15} /> Ask Notebook
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'quiz'}
            className={tab === 'quiz' ? 'active' : ''}
            onClick={() => switchTab('quiz')}
          >
            <Brain size={15} /> Mock Interview
          </button>
        </div>

        <div className="prep-scope">
          <select
            className="input prep-select"
            aria-label="Study subject scope"
            value={subjectId}
            onChange={(e) => handleSubjectChange(e.target.value)}
          >
            <option value="">All subjects (entire notebook)</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          {subjectId && categories.length > 0 && (
            <select
              className="input prep-select"
              aria-label="Study category scope"
              value={categoryId}
              onChange={(e) => handleCategoryChange(e.target.value)}
            >
              <option value="">All folders in subject</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          )}

          {!subjectId && categoryId && (
            <span className="scope-badge">
              Scoped to selected folder
              <button
                type="button"
                className="scope-badge-clear"
                aria-label="Clear folder scope"
                onClick={clearDirectFolderScope}
              >
                <X size={12} />
              </button>
            </span>
          )}
        </div>
      </div>

      {tab === 'chat' ? (
        <section aria-label="Ask Your Notebook">
          {chatError && (
            <div className="alert" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }} role="alert">
              <span>{chatError}</span>
              {failedQuestion && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm icon-btn"
                  disabled={asking}
                  onClick={() => askQuestion(failedQuestion)}
                >
                  <RotateCcw size={12} /> Retry
                </button>
              )}
            </div>
          )}

          {messages.length === 0 ? (
            <div className="empty-state prep-empty">
              <span className="empty-state-icon" aria-hidden="true">
                <MessageSquareText size={26} strokeWidth={1.8} />
              </span>
              <span className="empty-state-title">Ask your study notebook</span>
              <span>
                Every answer is retrieved from your saved notes, PDFs, Office docs, and diagrams with clickable source citations.
              </span>
              <div className="preset-row">
                {STARTER_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="preset-chip"
                    onClick={() => askQuestion(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="chat-thread">
              {messages.map((m, idx) =>
                m.role === 'user' ? (
                  <div key={idx} className="chat-user-msg">
                    <span className="chat-role-label">You asked</span>
                    <p>{m.content}</p>
                  </div>
                ) : (
                  <div key={idx} className="resource-card chat-ai-card">
                    <div className="resource-card-header">
                      <span className="type-chip" style={{ '--chip': 'var(--note-yellow)' }} aria-hidden="true">
                        <Sparkles size={15} />
                      </span>
                      <span className="resource-title">Notebook Tutor</span>
                      {m.sources?.length > 0 && (
                        <span className="section-count">
                          {m.sources.length} {m.sources.length === 1 ? 'citation' : 'citations'}
                        </span>
                      )}
                    </div>

                    <div className="chat-answer-text">{m.content}</div>

                    {m.sources?.length > 0 && (
                      <div className="citation-list">
                        <span className="field-label">Grounded Sources</span>
                        <div className="citation-grid">
                          {m.sources.map((src, sIdx) => (
                            <Link
                              key={src.id}
                              to={`/categories/${src.categoryId}`}
                              className="citation-card"
                            >
                              <span className="citation-head">
                                <span className="citation-idx">[{sIdx + 1}]</span>
                                <strong>{src.title}</strong>
                              </span>
                              <span className="meta">{src.subjectName} &rarr; {src.categoryName}</span>
                              {src.snippet && <span className="citation-snippet">{src.snippet}</span>}
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}

                    {m.followUps?.length > 0 && (
                      <div className="followup-row">
                        {m.followUps.map((f) => (
                          <button
                            key={f}
                            type="button"
                            className="preset-chip"
                            disabled={asking}
                            onClick={() => askQuestion(f)}
                          >
                            &rarr; {f}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ),
              )}
              {asking && <p className="loading-text">Searching your notebook &amp; drafting answer...</p>}
            </div>
          )}

          <form onSubmit={handleChatSubmit} className="form-inline chat-input-bar">
            <input
              className="input"
              placeholder="Ask anything about your notes, e.g. When does Dijkstra fail and why?"
              aria-label="Ask your notebook"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              disabled={asking}
            />
            <button className="btn btn-primary icon-btn" type="submit" disabled={asking || !question.trim()}>
              <Send size={15} /> {asking ? 'Thinking...' : 'Ask Notebook'}
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost icon-btn"
                onClick={() => { setMessages([]); setChatError(''); }}
              >
                <RotateCcw size={14} /> Clear
              </button>
            )}
          </form>
        </section>
      ) : (
        <section aria-label="AI Mock Interview">
          {quizError && <div className="alert" role="alert">{quizError}</div>}

          <form onSubmit={handleGenerateQuiz} className="form-card quiz-setup-bar">
            <div>
              <span className="field-label">Interview Depth</span>
              <select
                className="input"
                aria-label="Interview difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
              >
                {DIFFICULTIES.map(([val, label]) => (
                  <option key={val} value={val}>{label}</option>
                ))}
              </select>
            </div>

            <div>
              <span className="field-label">Questions</span>
              <select
                className="input"
                aria-label="Question count"
                value={quizCount}
                onChange={(e) => setQuizCount(Number(e.target.value))}
              >
                <option value={3}>3 questions</option>
                <option value={4}>4 questions</option>
                <option value={5}>5 questions</option>
              </select>
            </div>

            <button
              className="btn btn-primary icon-btn quiz-start-btn"
              type="submit"
              disabled={generatingQuiz}
            >
              <Brain size={16} />
              {generatingQuiz ? 'Preparing questions...' : questions.length ? 'New Quiz Round' : 'Generate Quiz'}
            </button>
          </form>

          {questions.length === 0 ? (
            <div className="empty-state prep-empty">
              <span className="empty-state-icon" aria-hidden="true">
                <Brain size={26} strokeWidth={1.8} />
              </span>
              <span className="empty-state-title">Ready for a mock interview?</span>
              <span>
                Generate realistic technical questions grounded in your notes, practice explaining your solution, and get instant rubric feedback.
              </span>
            </div>
          ) : (
            <div className="resource-list">
              {questions.map((q, idx) => {
                const ev = evaluations[q.id];
                const answerText = answers[q.id] || '';
                const isGrading = gradingId === q.id;
                return (
                  <div key={q.id} className="resource-card flashcard" style={{ '--i': idx }}>
                    <div className="flash-card-top">
                      <span className="meta flash-path">Question {idx + 1} of {questions.length}</span>
                      {ev && (
                        <span className={verdictStampClass(ev.verdict)}>
                          {ev.verdict} · {ev.score}/10
                        </span>
                      )}
                    </div>

                    <div className="resource-card-header">
                      <span className="resource-title">{q.question}</span>
                      {q.topic && (
                        <span className="badge" style={{ '--hl': highlightFor(q.topic) }}>
                          {q.topic}
                        </span>
                      )}
                    </div>

                    <div className="quiz-meta-row">
                      {q.hint && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm icon-btn"
                          onClick={() => setHintsOpen((h) => ({ ...h, [q.id]: !h[q.id] }))}
                        >
                          <HelpCircle size={13} /> {hintsOpen[q.id] ? 'Hide hint' : 'Show hint'}
                        </button>
                      )}
                      {q.categoryId && q.sourceTitle && (
                        <Link to={`/categories/${q.categoryId}`} className="btn btn-ghost btn-sm icon-btn">
                          <FolderOpen size={13} /> Source: {q.sourceTitle}
                        </Link>
                      )}
                    </div>

                    {hintsOpen[q.id] && q.hint && (
                      <div className="quiz-hint">
                        <Lightbulb size={15} />
                        <span>{q.hint}</span>
                      </div>
                    )}

                    <div style={{ marginTop: 12 }}>
                      <textarea
                        className="textarea"
                        placeholder="Write your interview response — cover core mechanics, time/space complexity, and edge cases..."
                        aria-label={`Your answer for question ${idx + 1}`}
                        value={answerText}
                        onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                      />
                      <div style={{ marginTop: 10, display: 'flex', gap: 10 }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm icon-btn"
                          disabled={isGrading || !answerText.trim()}
                          onClick={() => handleEvaluate(q)}
                        >
                          <Sparkles size={13} />
                          {isGrading ? 'Evaluating...' : ev ? 'Re-evaluate Answer' : 'Evaluate Answer'}
                        </button>
                      </div>
                    </div>

                    {ev && (
                      <div className="eval-card" role="region" aria-label={`Feedback for question ${idx + 1}`}>
                        <div className="eval-columns">
                          {ev.strengths?.length > 0 && (
                            <div className="eval-box eval-good">
                              <span className="eval-heading">
                                <CheckCircle2 size={14} /> What you nailed
                              </span>
                              <ul>
                                {ev.strengths.map((s) => <li key={s}>{s}</li>)}
                              </ul>
                            </div>
                          )}
                          {ev.gaps?.length > 0 && (
                            <div className="eval-box eval-gaps">
                              <span className="eval-heading">
                                <AlertCircle size={14} /> Missed or to sharpen
                              </span>
                              <ul>
                                {ev.gaps.map((g) => <li key={g}>{g}</li>)}
                              </ul>
                            </div>
                          )}
                        </div>
                        {ev.idealAnswer && (
                          <p className="resource-content resource-summary eval-ideal">
                            {ev.idealAnswer}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </Shell>
  );
}
