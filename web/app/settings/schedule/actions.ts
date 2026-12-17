"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { currentUser, requirePerm } from "@/lib/auth";
import { sql } from "@/lib/db";
import { describe, nextRun, type Sched } from "@/lib/schedule";

function back(msg: string): never {
  revalidatePath("/settings/schedule");
  redirect(`/settings/schedule?msg=${encodeURIComponent(msg)}`);
}

/** Save one schedule (FR-SET-06) and plan its next run. */
export async function saveSchedule(form: FormData) {
  await requirePerm("schedule.edit");
  const id = Number(form.get("id"));
  const [cur] = await sql()`select * from schedules where id = ${id}`;
  if (!cur) back("스케줄을 찾을 수 없습니다.");
  const frequency = String(form.get("frequency")) as Sched["frequency"];
  const s: Sched = {
    frequency,
    weekday: Number(form.get("weekday") ?? cur.weekday),
    day_of_month: Number(form.get("day_of_month") ?? cur.day_of_month),
    hour: Number(form.get("hour") ?? cur.hour),
    last_run_at: cur.last_run_at,
  };
  const enabled = form.get("enabled") === "on";
  if (!["daily", "weekly", "biweekly", "monthly"].includes(frequency)) back("주기를 고르세요.");
  if (!(s.weekday >= 1 && s.weekday <= 7 && s.day_of_month >= 1 && s.day_of_month <= 28 && s.hour >= 0 && s.hour <= 23)) back("요일·날짜·시각 값이 올바르지 않습니다.");
  const next = enabled ? nextRun(s) : null;
  const by = await currentUser();
  await sql()`
    update schedules set enabled = ${enabled}, frequency = ${s.frequency}, weekday = ${s.weekday},
      day_of_month = ${s.day_of_month}, hour = ${s.hour}, next_run_at = ${next}, updated_by = ${by}, updated_at = now()
    where id = ${id}`;
  await audit(by, "schedule.update", { set: cur.set_type, enabled, rule: describe(s), next: next?.toISOString() ?? null });
  back(enabled ? `저장했습니다. 다음 실행: ${describe(s)}` : "저장했습니다. 이 세트의 정기 수집을 껐습니다.");
}
