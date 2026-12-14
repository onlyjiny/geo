/** On/off switch that submits a server action (works without JavaScript). */
export function Toggle({ action, id, field, on, label, disabled }: {
  action: (f: FormData) => Promise<void>;
  id: number | string;
  field: string;
  on: boolean;
  label: string;
  disabled?: boolean;
}) {
  return (
    <form action={action} style={{ display: "inline" }}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name={field} value={on ? "0" : "1"} />
      <button className="toggle" role="switch" aria-checked={on} aria-label={label} disabled={disabled} />
    </form>
  );
}
