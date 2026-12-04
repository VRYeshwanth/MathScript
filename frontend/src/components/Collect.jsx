import React, { useEffect, useRef, useState } from 'react';
import { fetchTask, registerWriter, submitDrawing } from '../api.js';
import { getSymbolInfo } from '../symbols.js';
import CanvasPad from './CanvasPad.jsx';
import SymbolGlyph from './SymbolGlyph.jsx';

export default function Collect({ active }) {
  const [writer, setWriter] = useState(() => localStorage.getItem('writer') || '');
  const [task, setTask] = useState(null);
  const [strokes, setStrokes] = useState([]);
  const [consent, setConsent] = useState(false);
  const [starting, setStarting] = useState(false);
  const [loadingTask, setLoadingTask] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [showGuides, setShowGuides] = useState(true);

  const canvasRef = useRef(null);
  const inputMethodRef = useRef('unknown');
  const taskAbortRef = useRef(null);
  const savedTimerRef = useRef(null);

  const busy = starting || loadingTask || submitting;

  async function loadNextTask(targetWriter = writer) {
    if (!targetWriter) return;
    if (taskAbortRef.current) {
      taskAbortRef.current.abort();
    }
    const controller = new AbortController();
    taskAbortRef.current = controller;

    setLoadingTask(true);
    setError('');
    try {
      const nextTask = await fetchTask(targetWriter, controller.signal);
      setTask(nextTask);
      setStrokes([]);
    } catch (err) {
      if (err.name === 'AbortError') return;
      if (err.status === 404) {
        localStorage.removeItem('writer');
        setWriter('');
        setTask(null);
        setStrokes([]);
        setConsent(false);
      }
      setError(err.message);
    } finally {
      if (taskAbortRef.current === controller) {
        taskAbortRef.current = null;
        setLoadingTask(false);
      }
    }
  }

  useEffect(() => {
    if (writer) {
      loadNextTask(writer);
    }
    return () => {
      if (taskAbortRef.current) taskAbortRef.current.abort();
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, [writer]);

  async function handleStart() {
    if (!consent || busy) return;
    setStarting(true);
    setError('');
    try {
      const data = await registerWriter();
      localStorage.setItem('writer', data.writer);
      setWriter(data.writer);
    } catch (err) {
      setError(err.message);
    } finally {
      setStarting(false);
    }
  }

  async function handleSubmit() {
    if (busy || !task || !strokes.length || !canvasRef.current) return;
    setSubmitting(true);
    setError('');
    try {
      const blob = await new Promise((resolve, reject) => {
        canvasRef.current.toBlob(
          (result) => (result ? resolve(result) : reject(new Error('Failed to export drawing'))),
          'image/png'
        );
      });
      await submitDrawing({
        blob,
        writer,
        taskId: task.task,
        method: inputMethodRef.current,
      });
      setSavedNotice(true);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => setSavedNotice(false), 1800);
      await loadNextTask(writer);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function handleUndo() {
    if (busy || !strokes.length) return;
    setStrokes((prev) => prev.slice(0, -1));
  }

  function handleClear() {
    if (busy || !strokes.length) return;
    setStrokes([]);
  }

  async function handleCopyWriterId() {
    if (!writer || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(writer);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard access may be restricted in non-HTTPS contexts.
    }
  }

  useEffect(() => {
    if (!active || !writer || !task) return;
    function onKeyDown(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (e.key === 'Enter') {
        const tag = document.activeElement?.tagName;
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'A' || tag === 'TEXTAREA') return;
        if (strokes.length && !busy) {
          e.preventDefault();
          handleSubmit();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, writer, task, strokes, busy]);

  const symbolInfo = task ? getSymbolInfo(task.symbol) : null;

  return (
    <main>
      <div className={writer ? 'hero hero--compact' : 'hero'}>
        <div>
          <p className="eyebrow">Open Handwriting Dataset</p>
          <h1>Make your mark.</h1>
        </div>
        <p className="muted">Help train a model to understand handwritten mathematics.</p>
      </div>

      {!writer ? (
        <section className="card">
          <h2>Before you contribute</h2>
          <ul className="consent-list">
            <li>
              Your drawings and pseudonymous writer ID may be published in an open research dataset.
            </li>
            <li>Do not draw names or personal information. Participation is completely voluntary.</li>
            <li>
              Save your writer ID once generated if you ever need to request data removal before
              publication (copies already publicly downloaded cannot be recalled).
            </li>
          </ul>
          <div className="contact-box">
            {import.meta.env.VITE_CONTACT ||
              'Ask the project maintainer for removal using your writer ID.'}
          </div>
          <label className="consent-check">
            <input
              type="checkbox"
              checked={consent}
              disabled={starting}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>I consent to collection and public dataset release.</span>
          </label>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!consent || starting}
            onClick={handleStart}
          >
            {starting ? 'Starting…' : 'Start drawing'}
          </button>
        </section>
      ) : (
        <section className="card">
          {task ? (
            <>
              <div className="workspace-top">
                <span className="pill pill--accent">{task.count} samples contributed</span>
                <div className="workspace-top-right">
                  {savedNotice && (
                    <span className="pill pill--success" role="status">
                      Saved!
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => setShowGuides((g) => !g)}
                    aria-pressed={showGuides}
                  >
                    Guides: {showGuides ? 'On' : 'Off'}
                  </button>
                  <span className="pill">Draw one symbol</span>
                </div>
              </div>

              <div className="symbol-banner">
                <SymbolGlyph
                  symbol={task.symbol}
                  className="symbol-glyph"
                  ariaLabel={`Symbol ${task.symbol}`}
                />
                <div className="symbol-details">
                  <span className="pill">{symbolInfo.category}</span>
                  <span className="symbol-name">{symbolInfo.name}</span>
                </div>
              </div>

              <CanvasPad
                canvasRef={canvasRef}
                strokes={strokes}
                taskId={task.task}
                busy={busy}
                showGuides={showGuides}
                onStrokeComplete={(stroke) => setStrokes((prev) => [...prev, stroke])}
                onPointerType={(type) => {
                  inputMethodRef.current = type;
                }}
              />

              <div className="draw-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={busy || !strokes.length}
                  onClick={handleUndo}
                >
                  Undo
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || !strokes.length}
                  onClick={handleClear}
                >
                  Clear
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => loadNextTask(writer)}
                >
                  {loadingTask ? 'Loading…' : 'Skip'}
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={busy || !strokes.length}
                  onClick={handleSubmit}
                >
                  {submitting ? 'Saving…' : 'Submit & next'}
                </button>
              </div>

              <div className="draw-meta-footer">
                <div className="writer-id-group">
                  <span>Writer ID:</span>
                  <code className="mono">{writer}</code>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={handleCopyWriterId}
                  >
                    {copiedId ? 'Copied!' : 'Copy ID'}
                  </button>
                </div>
                <span>Tip: Ctrl+Z to undo</span>
              </div>
            </>
          ) : (
            <div>
              <p className="muted">
                {loadingTask ? 'Loading your next symbol…' : 'Ready to load a symbol prompt.'}
              </p>
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy}
                onClick={() => loadNextTask(writer)}
              >
                {loadingTask ? 'Loading…' : 'Load symbol'}
              </button>
              <div className="draw-meta-footer">
                <div className="writer-id-group">
                  <span>Writer ID:</span>
                  <code className="mono">{writer}</code>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={handleCopyWriterId}
                  >
                    {copiedId ? 'Copied!' : 'Copy ID'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {error && (
        <div role="alert" className="alert alert--error">
          {error}
        </div>
      )}
    </main>
  );
}
