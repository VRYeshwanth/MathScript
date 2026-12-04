import React, { useEffect, useRef } from 'react';

const CANVAS_WIDTH = 480;
const CANVAS_HEIGHT = 280;

function configureContext(ctx) {
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

function drawStrokePath(ctx, points) {
  if (!points.length) return;
  ctx.beginPath();
  if (points.length === 1) {
    ctx.moveTo(points[0].x, points[0].y);
    ctx.lineTo(points[0].x + 0.05, points[0].y + 0.05);
  } else {
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) {
      ctx.lineTo(points[i].x, points[i].y);
    }
  }
  ctx.stroke();
}

export default function CanvasPad({
  canvasRef,
  strokes,
  taskId,
  busy,
  showGuides,
  onStrokeComplete,
  onPointerType,
}) {
  const activePointerId = useRef(null);
  const currentStroke = useRef([]);
  const lastPoint = useRef(null);

  function renderAll(strokeList) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    configureContext(ctx);
    for (const stroke of strokeList) {
      drawStrokePath(ctx, stroke);
    }
  }

  useEffect(() => {
    activePointerId.current = null;
    currentStroke.current = [];
    lastPoint.current = null;
    renderAll(strokes);
  }, [strokes, taskId]);

  function toCanvasPoint(event) {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) * canvas.width) / rect.width,
      y: ((event.clientY - rect.top) * canvas.height) / rect.height,
    };
  }

  function handlePointerDown(e) {
    if (busy || activePointerId.current !== null) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    activePointerId.current = e.pointerId;
    onPointerType(e.pointerType || 'unknown');
    canvas.setPointerCapture(e.pointerId);

    const pt = toCanvasPoint(e);
    currentStroke.current = [pt];
    lastPoint.current = pt;

    const ctx = canvas.getContext('2d');
    configureContext(ctx);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pt.x + 0.05, pt.y + 0.05);
    ctx.stroke();
  }

  function handlePointerMove(e) {
    if (busy || activePointerId.current !== e.pointerId || !lastPoint.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    configureContext(ctx);

    const coalesced = e.nativeEvent?.getCoalescedEvents?.();
    const events = coalesced && coalesced.length ? coalesced : [e];

    for (const ev of events) {
      const pt = toCanvasPoint(ev);
      ctx.beginPath();
      ctx.moveTo(lastPoint.current.x, lastPoint.current.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      lastPoint.current = pt;
      currentStroke.current.push(pt);
    }
  }

  function handlePointerUp(e) {
    if (activePointerId.current !== e.pointerId) return;
    activePointerId.current = null;
    lastPoint.current = null;
    const completed = currentStroke.current;
    currentStroke.current = [];
    if (completed.length) {
      onStrokeComplete(completed);
    }
  }

  function handlePointerCancel(e) {
    if (activePointerId.current !== e.pointerId) return;
    activePointerId.current = null;
    lastPoint.current = null;
    currentStroke.current = [];
    renderAll(strokes);
  }

  return (
    <div className="canvas-wrap">
      <canvas
        ref={canvasRef}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        aria-label="Symbol drawing canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      />
      {showGuides && <div className="canvas-guide" aria-hidden="true" />}
      {!strokes.length && (
        <div className="canvas-hint" aria-hidden="true">
          Draw the requested symbol here
        </div>
      )}
    </div>
  );
}
