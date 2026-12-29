import { redirect } from "next/navigation";

/** Merged into the key screen; kept so that old links still work. */
export default function Providers() {
  redirect("/settings/keys");
}
