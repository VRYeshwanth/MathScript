import React, { useEffect, useRef, useState } from 'react';
import { fetchAdminImageBlob } from '../api.js';

export default function Preview({ id, secret, onInspect }) {
  const containerRef = useRef(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (visible) return;
    if (!('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    let active = true;
    let objectUrl = '';

    setUrl('');
    setFailed(false);

    fetchAdminImageBlob(id, secret, controller.signal)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((err) => {
        if (active && err.name !== 'AbortError') {
          setFailed(true);
        }
      });

    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [visible, id, secret, attempt]);

  return (
    <div ref={containerRef} className="preview-box">
      {failed ? (
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => setAttempt((n) => n + 1)}
        >
          Retry image
        </button>
      ) : url ? (
        <button
          type="button"
          className="preview-btn"
          title="Click to inspect full size"
          onClick={() => onInspect?.(url)}
        >
          <img
            src={url}
            alt="Submitted drawing"
            onError={() => setFailed(true)}
          />
        </button>
      ) : (
        <span className="muted" style={{ fontSize: 12 }}>
          {visible ? 'Loading…' : 'Preview'}
        </span>
      )}
    </div>
  );
}
