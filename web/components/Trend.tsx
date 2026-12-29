export function Bar({ value, own = false }: { value: number; own?: boolean }) {
  return (
    <div className={`bar${own ? " own" : ""}`}>
      <span style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}
