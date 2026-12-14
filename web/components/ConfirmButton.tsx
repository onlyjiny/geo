"use client";

/** Submit button that asks before an irreversible action. */
export function ConfirmButton({ action, id, text, label = "삭제" }: { action: (f: FormData) => Promise<void>; id: number | string; text: string; label?: string }) {
  return (
    <form action={action} onSubmit={(e) => { if (!window.confirm(text)) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <button className="btn danger">{label}</button>
    </form>
  );
}
