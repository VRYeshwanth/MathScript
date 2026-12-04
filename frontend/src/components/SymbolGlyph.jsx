import React, { useEffect, useRef } from 'react';

export default function SymbolGlyph({ symbol, className = '', ariaLabel }) {
  const boxRef = useRef(null);
  const canvasRef = useRef(null);

  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas || !symbol) return;

    function drawCentered() {
      const width = box.clientWidth;
      const height = box.clientHeight;
      if (!width || !height) return;

      const styles = window.getComputedStyle(box);
      const fontSize = parseFloat(styles.fontSize) || Math.round(Math.min(width, height) * 0.6);
      const fontWeight = styles.fontWeight || '600';
      const fontFamily = styles.fontFamily || 'system-ui, sans-serif';
      const color = styles.color || '#0f6241';

      const dpr = Math.max(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);

      if (canvas.width !== targetW) canvas.width = targetW;
      if (canvas.height !== targetH) canvas.height = targetH;

      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, targetW, targetH);

      // Render onto a generous offscreen scratch canvas to measure exact ink bounds.
      const scratchSize = Math.ceil(Math.max(targetW, targetH) * 2.5);
      const scratch = document.createElement('canvas');
      scratch.width = scratchSize;
      scratch.height = scratchSize;
      const sctx = scratch.getContext('2d');

      sctx.font = `${fontWeight} ${fontSize * dpr}px ${fontFamily}`;
      sctx.fillStyle = color;
      sctx.textAlign = 'center';
      sctx.textBaseline = 'middle';
      sctx.fillText(symbol, scratchSize / 2, scratchSize / 2);

      const pixels = sctx.getImageData(0, 0, scratchSize, scratchSize).data;
      let minX = scratchSize;
      let maxX = -1;
      let minY = scratchSize;
      let maxY = -1;

      for (let y = 0; y < scratchSize; y += 1) {
        const rowOffset = y * scratchSize;
        for (let x = 0; x < scratchSize; x += 1) {
          if (pixels[(rowOffset + x) * 4 + 3] > 16) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      if (maxX < minX || maxY < minY) {
        ctx.font = `${fontWeight} ${fontSize * dpr}px ${fontFamily}`;
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(symbol, targetW / 2, targetH / 2);
        return;
      }

      const inkW = maxX - minX + 1;
      const inkH = maxY - minY + 1;
      const maxDestW = targetW * 0.72;
      const maxDestH = targetH * 0.72;
      const scale = Math.min(1, maxDestW / inkW, maxDestH / inkH);

      const destW = inkW * scale;
      const destH = inkH * scale;
      const destX = (targetW - destW) / 2;
      const destY = (targetH - destH) / 2;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(scratch, minX, minY, inkW, inkH, destX, destY, destW, destH);
    }

    drawCentered();

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(drawCentered) : null;
    if (observer) observer.observe(box);
    return () => observer?.disconnect();
  }, [symbol]);

  return (
    <span ref={boxRef} className={className} role="img" aria-label={ariaLabel || symbol}>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{ width: '100%', height: '100%', display: 'block' }}
      />
    </span>
  );
}
