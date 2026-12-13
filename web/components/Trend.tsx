/** Tiny SVG line chart for the GEO score trend. */
export function Trend({ points }: { points: { label: string; value: number }[] }) {
  if (points.length === 0) return <p className="muted">공식 수집 결과가 쌓이면 추이가 표시됩니다.</p>;
  const W = 560, H = 140, P = 24;
  const xs = (i: number) => (points.length === 1 ? W / 2 : P + (i * (W - 2 * P)) / (points.length - 1));
  const ys = (v: number) => H - P - (v / 100) * (H - 2 * P);
  const d = points.map((p, i) => `${i ? "L" : "M"}${xs(i)},${ys(p.value)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="GEO Score 추이">
      {[0, 50, 100].map((g) => (
        <g key={g}>
          <line x1={P} x2={W - P} y1={ys(g)} y2={ys(g)} stroke="#e3e6eb" />
          <text x={2} y={ys(g) + 4} fontSize="10" fill="#646b78">{g}</text>
        </g>
      ))}
      <path d={d} fill="none" stroke="#1f5eff" strokeWidth="2" />
      {points.map((p, i) => (
        <g key={i}>
          <circle cx={xs(i)} cy={ys(p.value)} r="3.5" fill="#1f5eff" />
          <text x={xs(i)} y={ys(p.value) - 8} fontSize="10" textAnchor="middle" fill="#16181d">
            {p.value.toFixed(0)}
          </text>
          <text x={xs(i)} y={H - 6} fontSize="10" textAnchor="middle" fill="#646b78">{p.label}</text>
        </g>
      ))}
    </svg>
  );
}

export function Bar({ value, own = false }: { value: number; own?: boolean }) {
  return (
    <div className={`bar${own ? " own" : ""}`}>
      <span style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}
