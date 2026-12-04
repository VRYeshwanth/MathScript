import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteWriter,
  exportApprovedDataset,
  fetchAdminSamples,
  fetchAdminStats,
  reviewSample,
} from '../api.js';
import { getSymbolInfo } from '../symbols.js';
import Preview from './Preview.jsx';
import SymbolGlyph from './SymbolGlyph.jsx';

const PAGE_SIZE = 100;
const STATUSES = ['pending', 'approved', 'rejected'];
const CATEGORY_TABS = [
  { id: 'digits', label: 'Digits', categories: ['Digit'] },
  { id: 'arithmetic', label: 'Arithmetic', categories: ['Arithmetic'] },
  { id: 'comparison', label: 'Comparison', categories: ['Comparison'] },
  { id: 'greek', label: 'Greek', categories: ['Greek letter'] },
  { id: 'calculus', label: 'Calculus & Set', categories: ['Calculus & operator', 'Set theory'] },
  { id: 'all', label: 'All (40)', categories: null },
];
const emptyTotals = () => ({ pending: 0, approved: 0, rejected: 0 });

function summarizeStats(stats) {
  return stats.reduce((totals, row) => {
    for (const status of STATUSES) {
      totals[status] += Number(row[status] || 0);
    }
    return totals;
  }, emptyTotals());
}

function formatDate(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function Admin() {
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [secret, setSecret] = useState('');
  const [rows, setRows] = useState([]);
  const [classStats, setClassStats] = useState([]);
  const [totals, setTotals] = useState(emptyTotals);
  const [status, setStatus] = useState('pending');
  const [offset, setOffset] = useState(0);
  const [fullPage, setFullPage] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [reviewingId, setReviewingId] = useState('');
  const [showBreakdown, setShowBreakdown] = useState(true);
  const [activeCategory, setActiveCategory] = useState('digits');
  const [filterText, setFilterText] = useState('');
  const [copiedWriter, setCopiedWriter] = useState('');
  const [deleteDialog, setDeleteDialog] = useState(null); // { writerId: string }
  const [lightbox, setLightbox] = useState(null); // { url: string, row: object }

  const lockRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (lightbox) setLightbox(null);
        else if (deleteDialog && !busy) setDeleteDialog(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox, deleteDialog, busy]);

  const blocked = Boolean(busy || reviewingId);

  async function loadDashboard(
    targetStatus = status,
    targetOffset = offset,
    credential = secret,
    isLogin = false
  ) {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(isLogin ? 'Signing in…' : 'Loading…');
    setError('');
    setNotice('');

    try {
      let statsData;
      let sampleData;

      if (isLogin) {
        // Validate credentials sequentially so one wrong key counts as one failed attempt.
        statsData = await fetchAdminStats(credential);
        sampleData = await fetchAdminSamples(targetStatus, targetOffset, credential);
      } else {
        [sampleData, statsData] = await Promise.all([
          fetchAdminSamples(targetStatus, targetOffset, credential),
          fetchAdminStats(credential),
        ]);
      }

      let resolvedOffset = targetOffset;
      if (!sampleData.length && resolvedOffset > 0) {
        resolvedOffset = 0;
        sampleData = await fetchAdminSamples(targetStatus, resolvedOffset, credential);
      }
      if (!mountedRef.current) return;

      setRows(sampleData);
      setClassStats(statsData);
      setTotals(summarizeStats(statsData));
      setStatus(targetStatus);
      setOffset(resolvedOffset);
      setFullPage(sampleData.length === PAGE_SIZE);

      if (isLogin) {
        setSecret(credential);
        setKeyInput('');
        setShowKey(false);
      }
    } catch (err) {
      if (mountedRef.current) setError(err.message);
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy('');
    }
  }

  async function handleReview(row, destination) {
    if (lockRef.current || destination === status) return;
    lockRef.current = true;
    setReviewingId(row.id);
    setError('');
    setNotice('');

    try {
      await reviewSample(row.id, destination, secret);
      if (!mountedRef.current) return;

      const remaining = rows.filter((item) => item.id !== row.id);
      setRows(remaining);
      setTotals((prev) => ({
        ...prev,
        [status]: Math.max(0, prev[status] - 1),
        [destination]: prev[destination] + 1,
      }));
      setClassStats((prev) =>
        prev.map((c) =>
          c.label === row.label
            ? {
                ...c,
                [status]: Math.max(0, Number(c[status] || 0) - 1),
                [destination]: Number(c[destination] || 0) + 1,
              }
            : c
        )
      );

      if (lightbox?.row?.id === row.id) {
        setLightbox(null);
      }

      if (!remaining.length) {
        try {
          let nextOffset = offset;
          let refilled = await fetchAdminSamples(status, nextOffset, secret);
          if (!refilled.length && nextOffset > 0) {
            nextOffset = 0;
            refilled = await fetchAdminSamples(status, nextOffset, secret);
          }
          if (mountedRef.current) {
            setRows(refilled);
            setOffset(nextOffset);
            setFullPage(refilled.length === PAGE_SIZE);
          }
        } catch (refillErr) {
          if (mountedRef.current) {
            setError(`Review saved. Refresh to load more samples: ${refillErr.message}`);
          }
        }
      }
    } catch (err) {
      if (mountedRef.current) setError(err.message);
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setReviewingId('');
    }
  }

  async function handleConfirmDeleteWriter(e) {
    e.preventDefault();
    const targetId = (deleteDialog?.writerId || '').trim();
    if (!targetId || lockRef.current) return;

    lockRef.current = true;
    setBusy('Deleting writer…');
    setError('');
    setNotice('');

    try {
      const result = await deleteWriter(targetId, secret);
      if (!mountedRef.current) return;

      setDeleteDialog(null);
      setLightbox(null);
      const deletedCount = Number(result?.deleted ?? 0);
      setNotice(`Deleted writer and ${deletedCount} sample${deletedCount === 1 ? '' : 's'}.`);

      try {
        const [sampleData, statsData] = await Promise.all([
          fetchAdminSamples(status, 0, secret),
          fetchAdminStats(secret),
        ]);
        if (mountedRef.current) {
          setRows(sampleData);
          setOffset(0);
          setFullPage(sampleData.length === PAGE_SIZE);
          setClassStats(statsData);
          setTotals(summarizeStats(statsData));
        }
      } catch (refreshErr) {
        if (mountedRef.current) {
          setRows((prev) => prev.filter((item) => item.writer !== targetId));
          setError(`Writer deleted. Refresh dashboard: ${refreshErr.message}`);
        }
      }
    } catch (err) {
      if (mountedRef.current) setError(err.message);
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy('');
    }
  }

  async function handleDownloadExport() {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy('Preparing ZIP…');
    setError('');
    setNotice('');

    try {
      const blob = await exportApprovedDataset(secret);
      if (!mountedRef.current) return;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'mathscript-dataset.zip';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Approved dataset ZIP downloaded.');
    } catch (err) {
      if (mountedRef.current) setError(err.message);
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy('');
    }
  }

  function handleLogout() {
    if (lockRef.current) return;
    setSecret('');
    setKeyInput('');
    setShowKey(false);
    setRows([]);
    setClassStats([]);
    setTotals(emptyTotals());
    setStatus('pending');
    setOffset(0);
    setFullPage(false);
    setFilterText('');
    setError('');
    setNotice('');
    setDeleteDialog(null);
    setLightbox(null);
  }

  async function handleCopyWriter(writerId) {
    if (!navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(writerId);
      setCopiedWriter(writerId);
      setTimeout(() => {
        if (mountedRef.current) setCopiedWriter('');
      }, 1500);
    } catch {
      // Clipboard unavailable.
    }
  }

  const filteredRows = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => {
      const symName = getSymbolInfo(row.symbol).name.toLowerCase();
      return (
        row.symbol.toLowerCase() === q ||
        row.symbol.toLowerCase().includes(q) ||
        symName.includes(q) ||
        row.writer.toLowerCase().includes(q) ||
        row.method.toLowerCase().includes(q)
      );
    });
  }, [rows, filterText]);

  const categoryCounts = useMemo(() => {
    const map = {};
    for (const tab of CATEGORY_TABS) {
      const items = tab.categories
        ? classStats.filter((item) => tab.categories.includes(getSymbolInfo(item.symbol).category))
        : classStats;
      map[tab.id] = {
        items,
        total: items.reduce((sum, c) => sum + c.approved + c.pending + c.rejected, 0),
      };
    }
    return map;
  }, [classStats]);

  const visibleClassCards = categoryCounts[activeCategory]?.items || [];

  const leastCollected = useMemo(() => {
    if (!classStats.length) return null;
    return classStats.reduce((minItem, item) => {
      const minScore = minItem.approved + minItem.pending;
      const itemScore = item.approved + item.pending;
      return itemScore < minScore ? item : minItem;
    }, classStats[0]);
  }, [classStats]);

  if (!secret) {
    return (
      <main>
        <div className="hero" style={{ textAlign: 'center' }}>
          <p className="eyebrow">Administration</p>
          <h1>Dataset review</h1>
          <p className="muted">Sign in with your administrator key to inspect and export samples.</p>
        </div>

        <section className="card card--narrow">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (keyInput.trim()) loadDashboard('pending', 0, keyInput.trim(), true);
            }}
          >
            <label htmlFor="admin-key-input" style={{ display: 'block', fontWeight: 600, marginBottom: 6 }}>
              Admin key
            </label>
            <div className="password-field">
              <input
                id="admin-key-input"
                type={showKey ? 'text' : 'password'}
                className="input"
                placeholder="Enter admin key"
                autoComplete="current-password"
                value={keyInput}
                disabled={blocked}
                onChange={(e) => setKeyInput(e.target.value)}
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowKey((s) => !s)}
                aria-label={showKey ? 'Hide admin key' : 'Show admin key'}
              >
                {showKey ? 'Hide' : 'Show'}
              </button>
            </div>
            <button
              type="submit"
              className="btn btn--primary"
              style={{ width: '100%' }}
              disabled={blocked || !keyInput.trim()}
            >
              {busy || 'Load dashboard'}
            </button>
          </form>
          {error && (
            <div role="alert" className="alert alert--error">
              {error}
            </div>
          )}
        </section>
      </main>
    );
  }

  const rangeStart = rows.length ? offset + 1 : 0;
  const rangeEnd = offset + rows.length;

  return (
    <main>
      <div className="hero hero--compact">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>Dataset review</h1>
        </div>
        <div className="admin-toolbar-group">
          <button
            type="button"
            className="btn"
            disabled={blocked}
            onClick={() => loadDashboard(status, 0)}
          >
            Refresh
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={blocked}
            onClick={handleDownloadExport}
          >
            Export approved ZIP
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={blocked}
            onClick={() => setDeleteDialog({ writerId: '' })}
          >
            Delete writer
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            disabled={blocked}
            onClick={handleLogout}
          >
            Logout
          </button>
        </div>
      </div>

      {busy && (
        <div role="status" className="alert alert--info" style={{ marginTop: 0, marginBottom: 14 }}>
          {busy}
        </div>
      )}
      {notice && !busy && (
        <div role="status" className="alert alert--info" style={{ marginTop: 0, marginBottom: 14 }}>
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="alert alert--error" style={{ marginTop: 0, marginBottom: 14 }}>
          {error}
        </div>
      )}

      <div className="stats-grid">
        {STATUSES.map((s) => (
          <div key={s} className={`stat-card stat-card--${s}`}>
            <span className="stat-label">{s}</span>
            <span className="stat-value">{totals[s].toLocaleString()}</span>
          </div>
        ))}
      </div>

      <section className="card">
        <div className="breakdown-header">
          <div>
            <h2 style={{ marginBottom: 2 }}>Class breakdown</h2>
            <span className="muted" style={{ fontSize: 13 }}>
              Grouped by symbol category · click a card to filter the current page
            </span>
          </div>
          <div className="breakdown-header-actions">
            {leastCollected && (
              <span className="pill" title={`Lowest non-rejected count: ${getSymbolInfo(leastCollected.symbol).name}`}>
                Lowest: {leastCollected.symbol} ({(leastCollected.approved + leastCollected.pending).toLocaleString()})
              </span>
            )}
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => setShowBreakdown((v) => !v)}
              aria-expanded={showBreakdown}
            >
              {showBreakdown ? 'Hide breakdown' : 'Show breakdown'}
            </button>
          </div>
        </div>

        {showBreakdown && (
          <>
            <div className="category-tabs" role="tablist" aria-label="Symbol categories">
              {CATEGORY_TABS.map((tab) => {
                const entry = categoryCounts[tab.id] || { items: [], total: 0 };
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    className="cat-tab"
                    aria-selected={activeCategory === tab.id}
                    onClick={() => setActiveCategory(tab.id)}
                  >
                    <span>{tab.label}</span>
                    <span className="cat-tab-count">{entry.total.toLocaleString()}</span>
                  </button>
                );
              })}
            </div>

            <div className="class-cards-grid">
              {visibleClassCards.map((item) => {
                const info = getSymbolInfo(item.symbol);
                const total = item.approved + item.pending + item.rejected;
                const isSelected = filterText === item.symbol;
                const pctApproved = total ? (item.approved / total) * 100 : 0;
                const pctPending = total ? (item.pending / total) * 100 : 0;
                const pctRejected = total ? (item.rejected / total) * 100 : 0;

                return (
                  <button
                    key={item.label}
                    type="button"
                    className={`class-card ${isSelected ? 'class-card--active' : ''}`}
                    title={`${info.name}: ${item.approved.toLocaleString()} approved, ${item.pending.toLocaleString()} pending, ${item.rejected.toLocaleString()} rejected`}
                    onClick={() => setFilterText(isSelected ? '' : item.symbol)}
                  >
                    <div className="class-card-head">
                      <SymbolGlyph
                        symbol={item.symbol}
                        className="class-card-sym"
                        ariaLabel={info.name}
                      />
                      <div className="class-card-title">
                        <span className="class-card-name">{info.name}</span>
                        <span className="class-card-total">{total.toLocaleString()} total</span>
                      </div>
                    </div>

                    <div className="class-card-metrics">
                      <span className="metric-approved">{item.approved.toLocaleString()}A</span>
                      <span className="metric-pending">{item.pending.toLocaleString()}P</span>
                      <span className="metric-rejected">{item.rejected.toLocaleString()}R</span>
                    </div>

                    <div className="class-bar" aria-hidden="true">
                      <span className="class-bar-approved" style={{ width: `${pctApproved}%` }} />
                      <span className="class-bar-pending" style={{ width: `${pctPending}%` }} />
                      <span className="class-bar-rejected" style={{ width: `${pctRejected}%` }} />
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>

      <div className="queue-bar">
        <div className="segmented" role="group" aria-label="Sample status filter">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              disabled={blocked}
              aria-pressed={status === s}
              onClick={() => {
                if (s !== status) {
                  setFilterText('');
                  loadDashboard(s, 0);
                }
              }}
            >
              {s} ({totals[s].toLocaleString()})
            </button>
          ))}
        </div>

        <div className="queue-tools">
          <input
            type="search"
            className="input queue-search"
            placeholder="Filter symbol or writer…"
            aria-label="Filter loaded samples"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
          />
          <span className="muted" style={{ fontSize: 13 }}>
            {rows.length ? `${rangeStart}–${rangeEnd}` : '0'} shown
          </span>
          <button
            type="button"
            className="btn btn--sm"
            disabled={blocked || !offset}
            onClick={() => loadDashboard(status, Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={blocked || !fullPage || !rows.length}
            onClick={() => loadDashboard(status, offset + rows.length)}
          >
            Next
          </button>
        </div>
      </div>

      {!rows.length && !busy && (
        <section className="card" style={{ textAlign: 'center' }}>
          <p className="muted" style={{ margin: 0 }}>
            No {status} samples to display. Click Refresh to check for new submissions.
          </p>
        </section>
      )}

      {Boolean(rows.length) && !filteredRows.length && (
        <section className="card" style={{ textAlign: 'center' }}>
          <p className="muted" style={{ marginBottom: 10 }}>
            No samples on this page match “{filterText}”.
          </p>
          <button type="button" className="btn btn--sm" onClick={() => setFilterText('')}>
            Clear filter
          </button>
        </section>
      )}

      <div className="reviews-grid">
        {filteredRows.map((row) => {
          const info = getSymbolInfo(row.symbol);
          const dateLabel = formatDate(row.created);
          return (
            <article key={row.id} className="sample-card">
              <Preview
                id={row.id}
                secret={secret}
                onInspect={(url) => setLightbox({ url, row })}
              />

              <div className="sample-head">
                <span className="sample-symbol">{row.symbol}</span>
                <span className="sample-name" title={info.name}>
                  {info.name}
                </span>
              </div>

              <div className="sample-meta">
                <span>
                  {row.method}
                  {dateLabel ? ` · ${dateLabel}` : ''}
                </span>
                <div className="sample-writer-actions">
                  <code className="mono" title={row.writer}>
                    {row.writer.slice(0, 8)}
                  </code>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Copy full writer ID"
                    onClick={() => handleCopyWriter(row.writer)}
                  >
                    {copiedWriter === row.writer ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn--danger"
                    title="Delete this writer and all their samples"
                    disabled={blocked}
                    onClick={() => setDeleteDialog({ writerId: row.writer })}
                  >
                    Del
                  </button>
                </div>
              </div>

              <div className="sample-actions">
                {status !== 'approved' && (
                  <button
                    type="button"
                    className="btn btn--sm btn--approve"
                    disabled={blocked}
                    onClick={() => handleReview(row, 'approved')}
                  >
                    {reviewingId === row.id ? 'Saving…' : 'Approve'}
                  </button>
                )}
                {status !== 'rejected' && (
                  <button
                    type="button"
                    className="btn btn--sm btn--danger"
                    disabled={blocked}
                    onClick={() => handleReview(row, 'rejected')}
                  >
                    {reviewingId === row.id ? 'Saving…' : 'Reject'}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {deleteDialog && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!busy) setDeleteDialog(null);
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-writer-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="delete-writer-title">Delete writer data</h2>
            <p className="muted" style={{ fontSize: 14 }}>
              Permanently remove a contributor and all of their submitted samples from the database
              and image storage. This action cannot be undone.
            </p>
            <form onSubmit={handleConfirmDeleteWriter}>
              <label
                htmlFor="delete-writer-input"
                style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 6 }}
              >
                Full writer ID
              </label>
              <input
                id="delete-writer-input"
                type="text"
                className="input"
                placeholder="Paste 32-character writer ID"
                value={deleteDialog.writerId}
                disabled={Boolean(busy)}
                autoFocus
                onChange={(e) => setDeleteDialog({ writerId: e.target.value })}
              />
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={Boolean(busy)}
                  onClick={() => setDeleteDialog(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn--danger"
                  disabled={Boolean(busy) || !deleteDialog.writerId.trim()}
                >
                  {busy === 'Deleting writer…' ? 'Deleting…' : 'Delete permanently'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {lightbox && (
        <div className="modal-backdrop" onClick={() => setLightbox(null)}>
          <div
            className="modal modal--wide"
            role="dialog"
            aria-modal="true"
            aria-label="Inspect submitted drawing"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="workspace-top" style={{ marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                <span style={{ fontSize: 28, fontWeight: 700 }}>{lightbox.row.symbol}</span>
                <span style={{ fontWeight: 600 }}>{getSymbolInfo(lightbox.row.symbol).name}</span>
              </div>
              <button type="button" className="btn btn--sm" onClick={() => setLightbox(null)}>
                Close
              </button>
            </div>
            <img className="lightbox-img" src={lightbox.url} alt="Enlarged submitted drawing" />
            <div className="draw-meta-footer" style={{ maxWidth: '100%' }}>
              <span>
                Input: <strong>{lightbox.row.method}</strong> · Writer:{' '}
                <code className="mono">{lightbox.row.writer}</code>
              </span>
              <div className="admin-toolbar-group">
                {status !== 'approved' && (
                  <button
                    type="button"
                    className="btn btn--sm btn--approve"
                    disabled={blocked}
                    onClick={() => handleReview(lightbox.row, 'approved')}
                  >
                    Approve
                  </button>
                )}
                {status !== 'rejected' && (
                  <button
                    type="button"
                    className="btn btn--sm btn--danger"
                    disabled={blocked}
                    onClick={() => handleReview(lightbox.row, 'rejected')}
                  >
                    Reject
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
