import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Pencil, Trash2, Save, Undo2, AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { bulkUpdateDoctorSchedules } from "@/lib/api";
import type { AffiliatedDoctor, HospitalDoctorSchedule } from "@/lib/api";

const DAYS = [
  { key: "Sat", en: "Saturday", ar: "السبت" },
  { key: "Sun", en: "Sunday", ar: "الأحد" },
  { key: "Mon", en: "Monday", ar: "الاثنين" },
  { key: "Tue", en: "Tuesday", ar: "الثلاثاء" },
  { key: "Wed", en: "Wednesday", ar: "الأربعاء" },
  { key: "Thu", en: "Thursday", ar: "الخميس" },
  { key: "Fri", en: "Friday", ar: "الجمعة" },
];

type Period = "week" | "month" | "quarter" | "year" | "custom";
const PERIODS: { v: Period; en: string; ar: string }[] = [
  { v: "week", en: "Week", ar: "أسبوع" },
  { v: "month", en: "Month", ar: "شهر" },
  { v: "quarter", en: "Quarter (3 months)", ar: "3 أشهر" },
  { v: "year", en: "Year", ar: "سنة" },
  { v: "custom", en: "Custom range", ar: "فترة مخصصة" },
];

type Slot = { enabled: boolean; from: string; to: string };
interface Draft {
  days: Record<string, Slot>;
  period: Period | "";
  from: string;
  to: string;
  sessions: string;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function draftFromDoctor(d: AffiliatedDoctor): Draft {
  const days: Record<string, Slot> = Object.fromEntries(
    DAYS.map(x => [x.key, { enabled: false, from: "09:00", to: "17:00" }]),
  );
  for (const [k, raw] of Object.entries(d.schedule ?? {})) {
    const canon = DAYS.find(x => x.key.toLowerCase() === k.trim().slice(0, 3).toLowerCase())?.key;
    if (!canon || !raw) continue;
    const v = raw as { from?: string; to?: string; active?: boolean };
    days[canon] = {
      enabled: v.active !== false,
      from: v.from ?? "09:00",
      to: v.to ?? "17:00",
    };
  }
  return {
    days,
    period: (d.availabilityPeriod ?? "") as Period | "",
    from: d.availabilityFrom ?? "",
    to: d.availabilityTo ?? "",
    sessions: d.sessionsPerHour != null ? String(d.sessionsPerHour) : "",
  };
}

function toPayload(id: number, dr: Draft): HospitalDoctorSchedule {
  const schedule: Record<string, { from: string; to: string }> = {};
  for (const day of DAYS) {
    const s = dr.days[day.key];
    if (s?.enabled) schedule[day.key] = { from: s.from, to: s.to };
  }
  const sess = dr.sessions === "" ? null : Number(dr.sessions);
  return {
    id,
    schedule: Object.keys(schedule).length ? schedule : null,
    availabilityPeriod: dr.period === "" ? null : dr.period,
    availabilityFrom: dr.period === "custom" && dr.from ? dr.from : null,
    availabilityTo: dr.period === "custom" && dr.to ? dr.to : null,
    sessionsPerHour: sess,
  };
}

function validate(dr: Draft, isRTL: boolean): string[] {
  const errs: string[] = [];
  for (const day of DAYS) {
    const s = dr.days[day.key];
    if (!s?.enabled) continue;
    const name = isRTL ? day.ar : day.en;
    if (!TIME_RE.test(s.from) || !TIME_RE.test(s.to)) {
      errs.push(isRTL ? `${name}: صيغة الوقت غير صحيحة (HH:mm)` : `${name}: invalid time format (HH:mm)`);
    } else if (s.from >= s.to) {
      errs.push(isRTL ? `${name}: وقت البداية يجب أن يسبق النهاية` : `${name}: start time must be before end time`);
    }
  }
  if (dr.period === "custom") {
    if (!DATE_RE.test(dr.from) || !DATE_RE.test(dr.to)) {
      errs.push(isRTL ? "الفترة المخصصة تحتاج تاريخ بداية ونهاية" : "Custom range needs both start and end dates");
    } else if (dr.from > dr.to) {
      errs.push(isRTL ? "تاريخ البداية بعد تاريخ النهاية" : "Custom start date is after the end date");
    }
  }
  if (dr.sessions !== "") {
    const n = Number(dr.sessions);
    if (!Number.isInteger(n) || n < 1 || n > 12) {
      errs.push(isRTL ? "الجلسات في الساعة من 1 إلى 12" : "Sessions per hour must be 1 to 12");
    }
  }
  return errs;
}

const PUBLIC_KEYS = new Set(["affiliatedDoctors", "doctors", "doctor", "appointments-for-booking", "medicalCentersDirectory", "availability", "doctorAvailability", "doctor-availability", "clinics", "clinic"]);

interface Props {
  doctors: AffiliatedDoctor[];
  isRTL: boolean;
  onEdit: (doctor: AffiliatedDoctor) => void;
  onDelete: (id: number) => void;
  busy: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}

export function BulkDoctorSchedules({ doctors, isRTL, onEdit, onDelete, busy, onDirtyChange }: Props) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [showErrors, setShowErrors] = useState(false);

  const mutation = useMutation({ mutationFn: bulkUpdateDoctorSchedules });

  const dirtyIds = useMemo(() => {
    const ids: number[] = [];
    for (const d of doctors) {
      const dr = drafts[d.id];
      if (!dr) continue;
      if (JSON.stringify(toPayload(d.id, dr)) !== JSON.stringify(toPayload(d.id, draftFromDoctor(d)))) ids.push(d.id);
    }
    return ids;
  }, [doctors, drafts]);

  const errorsById = useMemo(() => {
    const m: Record<number, string[]> = {};
    for (const id of dirtyIds) {
      const e = validate(drafts[id]!, isRTL);
      if (e.length) m[id] = e;
    }
    return m;
  }, [dirtyIds, drafts, isRTL]);

  const isDirty = dirtyIds.length > 0;
  const saving = mutation.isPending;
  const locked = busy || saving;

  useEffect(() => { onDirtyChange?.(isDirty); }, [isDirty, onDirtyChange]);
  useEffect(() => () => { onDirtyChange?.(false); }, [onDirtyChange]);

  useEffect(() => {
    if (!isDirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    const leave = (event: MouseEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank"
        || link.href === window.location.href || link.getAttribute("href")?.startsWith("#")) return;
      if (!window.confirm(isRTL ? "لديك تعديلات غير محفوظة. هل تريد تجاهلها والمتابعة؟"
        : "You have unsaved schedule changes. Discard them and leave?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", h);
    document.addEventListener("click", leave, true);
    return () => {
      window.removeEventListener("beforeunload", h);
      document.removeEventListener("click", leave, true);
    };
  }, [isDirty, isRTL]);

  const getDraft = useCallback(
    (d: AffiliatedDoctor) => drafts[d.id] ?? draftFromDoctor(d),
    [drafts],
  );

  function patch(d: AffiliatedDoctor, fn: (x: Draft) => Draft) {
    setDrafts(prev => ({ ...prev, [d.id]: fn(prev[d.id] ?? draftFromDoctor(d)) }));
  }
  function setDay(d: AffiliatedDoctor, key: string, p: Partial<Slot>) {
    patch(d, x => ({ ...x, days: { ...x.days, [key]: { ...x.days[key]!, ...p } } }));
  }
  function toggle(id: number) {
    setOpen(prev => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }

  function discardAll() {
    setDrafts({});
    setShowErrors(false);
  }

  function save() {
    if (!isDirty || locked) return;
    if (Object.keys(errorsById).length) {
      setShowErrors(true);
      setOpen(prev => new Set([...prev, ...Object.keys(errorsById).map(Number)]));
      toast({
        variant: "destructive",
        title: isRTL ? "تحقق من البيانات" : "Fix the highlighted doctors",
        description: isRTL ? "بعض الجداول غير صالحة." : "Some schedules are invalid and were not saved.",
      });
      return;
    }
    const sent = new Set(dirtyIds);
    const payload = dirtyIds.map(id => toPayload(id, drafts[id]!));
    const pending = toast({
      title: isRTL ? "جارٍ الحفظ..." : "Saving changes...",
      description: isRTL ? `${payload.length} طبيب` : `${payload.length} doctor(s)`,
    });
    mutation.mutate(
      { doctors: payload },
      {
        onSuccess: () => {
          qc.setQueryData<AffiliatedDoctor[]>(["affiliatedDoctors"], current => current?.map(doctor => {
            const saved = payload.find(row => row.id === doctor.id);
            return saved ? { ...doctor, ...saved } : doctor;
          }));
          setDrafts(prev => {
            const n = { ...prev };
            sent.forEach(id => delete n[id]);
            return n;
          });
          setShowErrors(false);
          qc.invalidateQueries({ queryKey: ["affiliatedDoctors"] });
          qc.invalidateQueries({
            predicate: q => typeof q.queryKey[0] === "string" && PUBLIC_KEYS.has(q.queryKey[0] as string),
          });
          pending.update({
            id: pending.id,
            title: isRTL ? "تم حفظ التغييرات" : "Schedules saved",
            description: isRTL ? `تم تحديث ${payload.length} طبيب` : `${payload.length} doctor(s) updated`,
          });
        },
        onError: (err: unknown) => {
          pending.update({
            id: pending.id,
            variant: "destructive",
            title: isRTL ? "فشل الحفظ" : "Save failed",
            description:
              (err instanceof Error && err.message) ||
              (isRTL ? "تم الاحتفاظ بتعديلاتك. حاول مرة أخرى." : "Your edits are kept. Try again."),
          });
        },
      },
    );
  }

  const inputCls =
    "border border-gray-200 rounded-md px-2 py-1.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-50";

  function summaryDays(dr: Draft) {
    const act = DAYS.filter(x => dr.days[x.key]?.enabled);
    if (!act.length) return isRTL ? "لا أيام عمل" : "No working days";
    const first = dr.days[act[0]!.key]!;
    const same = act.every(x => dr.days[x.key]!.from === first.from && dr.days[x.key]!.to === first.to);
    const names = act.map(x => (isRTL ? x.ar : x.key)).join(isRTL ? "، " : ", ");
    return `${names} · ${same ? `${first.from}–${first.to}` : isRTL ? "أوقات مختلفة" : "varied times"}`;
  }

  return (
    <div data-testid="bulk-doctor-schedules" dir={isRTL ? "rtl" : "ltr"}>
      <div className="sticky top-0 z-10 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white/95 px-3 py-2.5 backdrop-blur">
        <div className="text-sm" data-testid="text-bulk-status" aria-live="polite">
          {isDirty ? (
            <span className="font-semibold text-amber-700">
              {isRTL ? `${dirtyIds.length} طبيب معدّل - لم يتم الحفظ` : `${dirtyIds.length} doctor(s) modified - unsaved`}
            </span>
          ) : (
            <span className="text-gray-500">{isRTL ? "لا توجد تغييرات" : "No pending changes"}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={discardAll}
            disabled={!isDirty || locked}
            data-testid="button-discard-all"
          >
            <Undo2 className="h-4 w-4" />
            {isRTL ? "تجاهل التغييرات" : "Discard"}
          </Button>
          <Button
            type="button"
            size="sm"
            className="gap-1.5 bg-[#D4A853] text-[#0F172A] hover:bg-[#C49A48]"
            onClick={save}
            disabled={!isDirty || locked}
            data-testid="button-save-all"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saving ? (isRTL ? "جارٍ الحفظ..." : "Saving...") : isRTL ? "حفظ كل التغييرات" : "Save All Changes"}
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        {doctors.map(doc => {
          const dr = getDraft(doc);
          const dirty = dirtyIds.includes(doc.id);
          const isOpen = open.has(doc.id);
          const errs = showErrors ? errorsById[doc.id] : undefined;
          const panelId = `schedule-panel-${doc.id}`;
          return (
            <div
              key={doc.id}
              data-testid={`row-doctor-${doc.id}`}
              className={`rounded-xl border bg-white transition-colors ${errs ? "border-red-300" : dirty ? "border-amber-300" : "border-gray-200"}`}
            >
              <div className="flex items-center gap-2 p-2.5 sm:gap-3 sm:p-3">
                <button
                  type="button"
                  onClick={() => toggle(doc.id)}
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  aria-label={`${isRTL ? "تعديل الجدول" : "Toggle schedule"}: ${isRTL ? doc.nameAr || doc.name : doc.name}`}
                  data-testid={`button-toggle-${doc.id}`}
                  className="flex min-w-0 flex-1 items-center gap-3 text-start"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                    {(doc.name ?? "?")[0]?.toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2">
                      <span className="truncate text-sm font-semibold text-gray-900" data-testid={`text-name-${doc.id}`}>
                        {isRTL ? doc.nameAr || doc.name : doc.name}
                      </span>
                      {(isRTL ? doc.name : doc.nameAr) && (
                        <span className="truncate text-xs text-gray-400" dir={isRTL ? "ltr" : "rtl"}>
                          {isRTL ? doc.name : doc.nameAr}
                        </span>
                      )}
                      {dirty && (
                        <span
                          className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
                          data-testid={`badge-modified-${doc.id}`}
                        >
                          {isRTL ? "معدّل" : "Modified"}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-gray-500">
                      {doc.specialtyName && <span>{isRTL ? doc.specialtyNameAr ?? doc.specialtyName : doc.specialtyName}</span>}
                      {doc.fee != null && <span>{doc.fee} EGP</span>}
                      <span className="text-gray-400" data-testid={`text-days-${doc.id}`}>{summaryDays(dr)}</span>
                    </span>
                  </span>
                  <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                </button>
                <div className="flex shrink-0 items-center">
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => onEdit(doc)}
                    disabled={locked || isDirty}
                    title={isDirty ? (isRTL ? "احفظ أو تجاهل التغييرات أولاً" : "Save or discard changes first") : undefined}
                    aria-label={isRTL ? "تعديل بيانات الطبيب" : "Edit doctor profile"}
                    data-testid={`button-edit-${doc.id}`}
                  >
                    <Pencil className="h-4 w-4 text-gray-400" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => onDelete(doc.id)}
                    disabled={locked || isDirty}
                    title={isDirty ? (isRTL ? "احفظ أو تجاهل التغييرات أولاً" : "Save or discard changes first") : undefined}
                    aria-label={isRTL ? "حذف الطبيب" : "Delete doctor"}
                    data-testid={`button-delete-${doc.id}`}
                  >
                    <Trash2 className="h-4 w-4 text-red-400" />
                  </Button>
                </div>
              </div>

              {isOpen && (
                <div id={panelId} className="space-y-4 border-t border-gray-100 p-3 sm:p-4" data-testid={`panel-schedule-${doc.id}`}>
                  {errs && (
                    <div role="alert" className="flex gap-2 rounded-lg bg-red-50 p-2.5 text-xs text-red-700" data-testid={`error-doctor-${doc.id}`}>
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <ul className="space-y-0.5">{errs.map(e => <li key={e}>{e}</li>)}</ul>
                    </div>
                  )}
                  <div className="overflow-hidden rounded-lg border">
                    {DAYS.map(day => {
                      const s = dr.days[day.key]!;
                      const label = isRTL ? day.ar : day.en;
                      return (
                        <div
                          key={day.key}
                          className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3 py-2 last:border-b-0 ${s.enabled ? "bg-primary/5" : "bg-gray-50/50"}`}
                        >
                          <Switch
                            checked={s.enabled}
                            onCheckedChange={v => setDay(doc, day.key, { enabled: v })}
                            disabled={locked}
                            aria-label={`${label} - ${isRTL ? "يوم عمل" : "working day"}`}
                            data-testid={`switch-day-${doc.id}-${day.key}`}
                          />
                          <span className="w-24 shrink-0 text-sm font-medium text-gray-700">{label}</span>
                          {s.enabled ? (
                            <div className="flex items-center gap-2" dir="ltr">
                              <input
                                type="time"
                                value={s.from}
                                disabled={locked}
                                onChange={e => setDay(doc, day.key, { from: e.target.value })}
                                aria-label={`${label} ${isRTL ? "من" : "from"}`}
                                data-testid={`input-from-${doc.id}-${day.key}`}
                                className={`${inputCls} w-[6.5rem]`}
                              />
                              <span className="text-xs text-gray-400">—</span>
                              <input
                                type="time"
                                value={s.to}
                                disabled={locked}
                                onChange={e => setDay(doc, day.key, { to: e.target.value })}
                                aria-label={`${label} ${isRTL ? "إلى" : "to"}`}
                                data-testid={`input-to-${doc.id}-${day.key}`}
                                className={`${inputCls} w-[6.5rem]`}
                              />
                            </div>
                          ) : (
                            <span className="text-xs text-gray-400">{isRTL ? "إجازة" : "Day off"}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor={`period-${doc.id}`} className="text-xs font-medium text-gray-700">
                        {isRTL ? "مدة إتاحة الحجز" : "Booking Availability Period"}
                      </label>
                      <select
                        id={`period-${doc.id}`}
                        value={dr.period}
                        disabled={locked}
                        onChange={e => patch(doc, x => ({ ...x, period: e.target.value as Period | "" }))}
                        data-testid={`select-period-${doc.id}`}
                        className={`${inputCls} w-full py-2 text-sm`}
                      >
                        <option value="">{isRTL ? "غير محدد" : "Not set"}</option>
                        {PERIODS.map(p => <option key={p.v} value={p.v}>{isRTL ? p.ar : p.en}</option>)}
                      </select>
                      {dr.period === "custom" && (
                        <div className="grid grid-cols-2 gap-2" dir="ltr">
                          <input
                            type="date"
                            value={dr.from}
                            disabled={locked}
                            onChange={e => patch(doc, x => ({ ...x, from: e.target.value }))}
                            aria-label={isRTL ? "تاريخ البداية" : "Range start date"}
                            data-testid={`input-range-from-${doc.id}`}
                            className={inputCls}
                          />
                          <input
                            type="date"
                            value={dr.to}
                            disabled={locked}
                            onChange={e => patch(doc, x => ({ ...x, to: e.target.value }))}
                            aria-label={isRTL ? "تاريخ النهاية" : "Range end date"}
                            data-testid={`input-range-to-${doc.id}`}
                            className={inputCls}
                          />
                        </div>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor={`sessions-${doc.id}`} className="text-xs font-medium text-gray-700">
                        {isRTL ? "عدد الجلسات في الساعة" : "Sessions per Hour"}
                      </label>
                      <input
                        id={`sessions-${doc.id}`}
                        type="number"
                        min={1}
                        max={12}
                        step={1}
                        inputMode="numeric"
                        value={dr.sessions}
                        disabled={locked}
                        placeholder={isRTL ? "غير محدد" : "Not set"}
                        onChange={e => patch(doc, x => ({ ...x, sessions: e.target.value }))}
                        data-testid={`input-sessions-${doc.id}`}
                        className={`${inputCls} w-full py-2 text-sm`}
                      />
                      {dr.sessions !== "" && Number(dr.sessions) >= 1 && (
                        <p className="text-[11px] text-gray-400">
                          {Math.round(60 / Number(dr.sessions))} {isRTL ? "دقيقة لكل جلسة" : "min per session"}
                        </p>
                      )}
                    </div>
                  </div>

                  {dirty && (
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="gap-1.5 text-gray-600"
                        disabled={locked}
                        onClick={() =>
                          setDrafts(prev => {
                            const n = { ...prev };
                            delete n[doc.id];
                            return n;
                          })
                        }
                        data-testid={`button-reset-${doc.id}`}
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                        {isRTL ? "إعادة ضبط هذا الطبيب" : "Reset this doctor"}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default BulkDoctorSchedules;
