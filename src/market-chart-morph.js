// The chart engine owns the bars, axes and current type. These are paint-only
// ghosts on that same price pane; never build a second series or move the view.
export function attachCloseMorph(chart, host) {
  const win = host.ownerDocument.defaultView;
  const reduced = win.matchMedia("(prefers-reduced-motion: reduce)");
  let previous = chart.type, overlay, frame = 0;
  function stop() {
    win.cancelAnimationFrame(frame);
    overlay?.remove();
    overlay = null;
    delete host.dataset.closeMorph;
  }
  function draw(context, amount, toLine) {
    const { painter, coords, palette } = context;
    const { from, to } = chart.timeScale.visibleRange();
    const bars = chart.bars;
    const ctx = painter.ctx;
    ctx.globalAlpha = (1 - amount) * .84;
    if (toLine) {
      const width = Math.min(9, Math.max(2, chart.timeScale.barSpacing * .68));
      for (let i = Math.max(0, from); i <= Math.min(bars.length - 1, to); i++) {
        const { time, open, high, low, close } = bars[i];
        const x = coords.timeToX(time), settle = coords.priceToY(close);
        const y = price => settle + (coords.priceToY(price) - settle) * (1 - amount);
        const color = close >= open ? palette.up : palette.down;
        painter.vLine(x, y(high), y(low), color);
        ctx.fillStyle = color;
        ctx.fillRect(x - width / 2, Math.min(y(open), settle), width, Math.max(1, Math.abs(y(open) - settle)));
      }
    } else {
      ctx.beginPath();
      for (let i = Math.max(0, from - 1); i <= Math.min(bars.length - 1, to + 1); i++) {
        const a = bars[i];
        const x = coords.timeToX(a.time), y = coords.priceToY(a.close);
        if (i === Math.max(0, from - 1)) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineJoin = "round";
      ctx.lineWidth = 2;
      ctx.strokeStyle = palette.accent;
      ctx.stroke();
    }
  }
  function typeChanged(type) {
    const from = previous;
    previous = type;
    stop();
    if (!(from === "candles" && type === "line" || from === "line" && type === "candles")) return;
    const range = chart.timeScale.visibleRange();
    if (reduced.matches || host.ownerDocument.visibilityState !== "visible" ||
        !host.getClientRects().length || chart.bars.length < 2 || range.to - range.from > 160) return;
    const start = win.performance.now();
    host.dataset.closeMorph = type;
    let progress = 0;
    overlay = chart.addOverlay({ render: context => draw(context, 1 - (1 - progress) ** 2, type === "line") });
    function tick(now) {
      if (now - start >= 240 || reduced.matches || !host.getClientRects().length) {
        stop();
        return;
      }
      progress = Math.max(0, (now - start) / 240);
      overlay?.redraw();
      frame = win.requestAnimationFrame(tick);
    }
    frame = win.requestAnimationFrame(tick);
  }
  const disposers = [
    chart.on("chartTypeChange", typeChanged),
    chart.on("symbolChange", stop),
    chart.on("loadingChange", loading => { if (loading) stop(); }),
    chart.on("dataChange", stop),
    chart.on("visibleRangeChange", stop),
  ];
  reduced.addEventListener?.("change", stop);
  return () => {
    stop();
    disposers.forEach(dispose => dispose());
    reduced.removeEventListener?.("change", stop);
  };
}
