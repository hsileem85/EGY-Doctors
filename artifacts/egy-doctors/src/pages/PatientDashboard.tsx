import { useState, useEffect, useRef } from "react";
import { CalendarDays, Bell, User, Pill, Stethoscope, LogOut, Settings, Globe, Mail, MessageSquare, X, Pencil, CalendarPlus, ChevronDown, Wallet, Star } from "lucide-react";
import { useSearch } from "wouter";
import { Layout } from "@/components/layout/Layout";
import { WalletTab } from "@/components/dashboard/WalletTab";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useLanguage } from "@/context/LanguageContext";
import { useAuth } from "@/context/AuthContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getAppointments, getPreferences, updatePreferences, updateAppointmentStatus, updateAppointment, getReviewEligibility, submitReview, confirmAppointmentVisit, reportAppointmentVisitDispute, type UserPreferences, type ApiAppointment } from "@/lib/api";
import { trackEvent } from "@/lib/analytics";

type View = "appointments" | "wallet" | "preferences";

function getViewFromSearch(search: string): View {
  const view = new URLSearchParams(search).get("view");
  return view === "wallet" || view === "preferences" ? view : "appointments";
}

export default function PatientDashboard() {
  const { dir, lang, setLang } = useLanguage();
  const { user, signOut } = useAuth();
  const isRTL = dir === "rtl";
  const search = useSearch();
  const reviewParam = new URLSearchParams(search).get("review");
  const requestedReviewId = reviewParam && /^\d+$/.test(reviewParam) ? Number(reviewParam) : undefined;
  const [activeView, setActiveView] = useState<View>(() => getViewFromSearch(search));
  const qc = useQueryClient();

  const [editApt, setEditApt] = useState<ApiAppointment | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewText, setReviewText] = useState("");
  const [dismissedReviewId, setDismissedReviewId] = useState<number | null>(null);
  const [dismissedVisitConfirmationId, setDismissedVisitConfirmationId] = useState<number | null>(null);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeReason, setDisputeReason] = useState<"did_not_attend" | "did_not_pay">("did_not_attend");
  const [disputeExplanation, setDisputeExplanation] = useState("");
  const wasReviewDialogOpen = useRef(false);

  const firstName = user?.name?.split(" ")[0] ?? (isRTL ? "مريض" : "Patient");

  useEffect(() => {
    if (user?.siteLanguage) setLang(user.siteLanguage);
  }, [user?.siteLanguage]);

  useEffect(() => {
    setActiveView(getViewFromSearch(search));
  }, [search]);

  const { data: appointments = [], isLoading } = useQuery({
    queryKey: ["patient-appointments", user?.id],
    queryFn: () => getAppointments({ patientUserId: user!.id }),
    enabled: !!user?.id,
    refetchInterval: 5_000,
    refetchOnWindowFocus: true,
  });
  const pendingVisitConfirmation = appointments.find(
    (appointment) => appointment.status === "pending_patient_confirmation",
  ) ?? null;
  const { data: reviewEligibility } = useQuery({
    queryKey: ["patient-review-eligibility", user?.id, requestedReviewId],
    queryFn: () => getReviewEligibility(requestedReviewId),
    enabled: !!user?.id,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (reviewEligibility && (
      reviewEligibility.appointmentId !== dismissedReviewId
      || reviewEligibility.appointmentId === requestedReviewId
    )) {
      setReviewOpen(true);
      setReviewRating(0);
      setReviewText("");
    }
  }, [reviewEligibility?.appointmentId, requestedReviewId]);

  const reviewDialogOpen = reviewOpen && !!reviewEligibility;
  useEffect(() => {
    if (reviewDialogOpen && !wasReviewDialogOpen.current && reviewEligibility) {
      trackEvent("review_prompt_opened", {
        language: lang,
        cashback_amount: reviewEligibility.cashbackAmount,
      });
    }
    wasReviewDialogOpen.current = reviewDialogOpen;
  }, [reviewDialogOpen, reviewEligibility?.cashbackAmount, lang]);

  const reviewMut = useMutation({
    mutationFn: () => {
      if (!reviewEligibility || !user || reviewRating < 1) throw new Error(isRTL ? "يرجى اختيار تقييم من 1 إلى 5 نجوم" : "Please choose a rating from 1 to 5 stars");
      return submitReview(reviewEligibility.doctorId, {
        appointmentId: reviewEligibility.appointmentId,
        rating: reviewRating,
        ...(reviewText.trim() ? { text: reviewText.trim() } : {}),
      });
    },
    onSuccess: (result) => {
      trackEvent("review_submitted", {
        language: lang,
        cashback_amount: result.cashbackAmount,
      });
      if (result.cashbackAmount > 0) {
        trackEvent("cashback_credited", {
          language: lang,
          cashback_amount: result.cashbackAmount,
        });
      }
      setReviewOpen(false);
      setDismissedReviewId(reviewEligibility?.appointmentId ?? null);
      qc.invalidateQueries({ queryKey: ["patient-review-eligibility", user?.id] });
      qc.invalidateQueries({ queryKey: ["patient-appointments", user?.id] });
      qc.invalidateQueries({ queryKey: ["notifications-unread-count"] });
      qc.invalidateQueries({ queryKey: ["/api/wallet"] });
      qc.invalidateQueries({ queryKey: ["wallet"] });
    },
  });

  const cancelMut = useMutation({
    mutationFn: (id: number) => updateAppointmentStatus(id, "cancelled"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["patient-appointments", user?.id] }),
  });

  const confirmVisitMut = useMutation({
    mutationFn: (id: number) => confirmAppointmentVisit(id),
    onSuccess: async (updatedAppointment) => {
      const key = ["patient-appointments", user?.id];
      qc.setQueryData<ApiAppointment[]>(key, (current) =>
        current?.map((appointment) =>
          appointment.id === updatedAppointment.id ? updatedAppointment : appointment
        )
      );
      setDismissedVisitConfirmationId(updatedAppointment.id);
      await Promise.all([
        qc.invalidateQueries({ queryKey: key }),
        qc.invalidateQueries({ queryKey: ["/api/wallet"] }),
        qc.invalidateQueries({ queryKey: ["wallet"] }),
      ]);
    },
  });

  const reportDisputeMut = useMutation({
    mutationFn: ({ id, reason, explanation }: {
      id: number;
      reason: "did_not_attend" | "did_not_pay";
      explanation?: string;
    }) => reportAppointmentVisitDispute(id, { reason, ...(explanation ? { explanation } : {}) }),
    onSuccess: async (updatedAppointment) => {
      const key = ["patient-appointments", user?.id];
      qc.setQueryData<ApiAppointment[]>(key, (current) =>
        current?.map((appointment) =>
          appointment.id === updatedAppointment.id ? updatedAppointment : appointment
        )
      );
      setDisputeOpen(false);
      setDisputeExplanation("");
      setDismissedVisitConfirmationId(updatedAppointment.id);
      await qc.invalidateQueries({ queryKey: key });
    },
  });

  const editMut = useMutation({
    mutationFn: ({ id, date, time }: { id: number; date: string; time: string }) =>
      updateAppointment(id, { appointmentDate: date, appointmentTime: time }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["patient-appointments", user?.id] });
      setEditApt(null);
    },
  });

  const today = new Date().toISOString().split("T")[0];

  const upcoming = appointments
    .filter(a => (a.appointmentDate >= today || a.status === "pending_patient_confirmation" || a.status === "disputed") && a.status !== "cancelled")
    .sort((a, b) => a.appointmentDate.localeCompare(b.appointmentDate));

  const addToCalendar = (apt: ApiAppointment, reminderMinutes: number | null) => {
    const [year, month, day] = apt.appointmentDate.split("-").map(Number);
    const [hour, minute] = (apt.appointmentTime ?? "09:00").split(":").map(Number);
    const pad = (n: number) => String(n).padStart(2, "0");
    // Use TZID=Africa/Cairo so all calendar apps honour the local appointment time
    const dtLocal = `${year}${pad(month)}${pad(day)}T${pad(hour)}${pad(minute)}00`;
    const endHour = hour + 1 > 23 ? 23 : hour + 1;
    const dtLocalEnd = `${year}${pad(month)}${pad(day)}T${pad(endHour)}${pad(minute)}00`;
    // DTSTAMP must be current UTC time
    const now = new Date();
    const dtStamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth()+1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
    const doctorLabel = apt.doctorName ?? `Doctor #${apt.doctorId}`;
    const specialtyLabel = apt.specialty ? ` (${apt.specialty})` : "";
    const valarm = reminderMinutes !== null ? [
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:Reminder: appointment with ${doctorLabel}`,
      `TRIGGER:-PT${reminderMinutes}M`,
      "END:VALARM",
    ] : [];
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//EGY Doctors//EN",
      "CALSCALE:GREGORIAN",
      // VTIMEZONE for Africa/Cairo — UTC+2 year-round (no DST since 2011)
      "BEGIN:VTIMEZONE",
      "TZID:Africa/Cairo",
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      "TZOFFSETFROM:+0200",
      "TZOFFSETTO:+0200",
      "TZNAME:EET",
      "END:STANDARD",
      "END:VTIMEZONE",
      "BEGIN:VEVENT",
      `UID:apt-${apt.id}@egydoctors.com`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=Africa/Cairo:${dtLocal}`,
      `DTEND;TZID=Africa/Cairo:${dtLocalEnd}`,
      `SUMMARY:Appointment with ${doctorLabel}${specialtyLabel}`,
      `DESCRIPTION:Appointment with ${doctorLabel}${specialtyLabel} on ${apt.appointmentDate} at ${apt.appointmentTime ?? ""}`,
      ...valarm,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `appointment-${apt.id}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const recentActivity = appointments
    .filter(a => a.appointmentDate < today)
    .sort((a, b) => b.appointmentDate.localeCompare(a.appointmentDate))
    .slice(0, 4);

  const visitCount = appointments.filter(a => a.status !== "cancelled").length;

  const navItems: { view: View; icon: React.ReactNode; label: string }[] = [
    { view: "appointments", icon: <CalendarDays className="h-4 w-4" />, label: isRTL ? "مواعيدي" : "My Appointments" },
    { view: "wallet", icon: <Wallet className="h-4 w-4" />, label: isRTL ? "محفظتي" : "My Wallet" },
    { view: "preferences", icon: <Settings className="h-4 w-4" />, label: isRTL ? "الإعدادات" : "Preferences" },
  ];

  return (
    <Layout>
      <div className="flex min-h-[calc(100vh-4rem)] bg-gray-50/50">
        {/* Sidebar */}
        <aside className="w-64 border-e bg-white hidden md:block">
          <div className="p-6">
            <div className="flex items-center gap-3 mb-8">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-lg">
                {firstName[0]?.toUpperCase() ?? "P"}
              </div>
              <div>
                <h3 className="font-bold text-sm">{user?.name ?? firstName}</h3>
                <p className="text-xs text-gray-500">{isRTL ? "مريض" : "Patient"}</p>
              </div>
            </div>

            <nav className="space-y-1">
              {navItems.map(item => (
                <button
                  key={item.view}
                  onClick={() => setActiveView(item.view)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg font-medium text-sm transition-colors text-left ${
                    activeView === item.view
                      ? "bg-primary/10 text-primary"
                      : "text-gray-600 hover:bg-gray-100"
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
              <button
                onClick={signOut}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-gray-600 hover:bg-red-50 hover:text-red-600 font-medium text-sm transition-colors"
              >
                <LogOut className="h-4 w-4" />
                {isRTL ? "تسجيل الخروج" : "Sign Out"}
              </button>
            </nav>
          </div>
        </aside>

        {/* Mobile tab bar */}
        <div className="md:hidden w-full fixed bottom-0 left-0 z-40 bg-white border-t border-gray-200 flex">
          {navItems.map(item => (
            <button
              key={item.view}
              onClick={() => setActiveView(item.view)}
              className={`flex-1 flex flex-col items-center justify-center gap-1 py-3 text-xs font-semibold transition-colors ${
                activeView === item.view
                  ? "text-primary"
                  : "text-gray-500"
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>

        {/* Main Content */}
        <main className="flex-1 p-4 pb-24 md:pb-8 md:p-8">
          <div className="max-w-5xl mx-auto">

            {/* ── Appointments View ── */}
            {activeView === "appointments" && (
              <>
                <div className="mb-8 flex items-center justify-between">
                  <div>
                    <h1 className="text-2xl font-bold text-gray-900">
                      {isRTL ? `مرحباً، ${firstName}` : `Welcome back, ${firstName}`}
                    </h1>
                    <p className="text-gray-500">
                      {isRTL
                        ? "هنا ملخص صحتك ومواعيدك القادمة."
                        : "Here is your health summary and upcoming schedule."}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" className="gap-2 text-gray-500 md:hidden" onClick={signOut}>
                    <LogOut className="h-4 w-4" />
                    {isRTL ? "خروج" : "Sign Out"}
                  </Button>
                </div>

                {/* Quick Stats */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
                  <Card>
                    <CardContent className="p-4 flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-amber-50 flex items-center justify-center">
                        <Pill className="h-5 w-5 text-amber-500" />
                      </div>
                      <div>
                        <p className="text-sm text-gray-500">{isRTL ? "أدوية" : "Medications"}</p>
                        <p className="text-sm text-gray-400 italic">
                          {isRTL ? "الخدمة قادمة قريباً" : "Service coming soon"}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="p-4 flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-[#D4A853]/10 flex items-center justify-center">
                        <Stethoscope className="h-5 w-5 text-[#D4A853]" />
                      </div>
                      <div>
                        <p className="text-sm text-gray-500">{isRTL ? "زيارات" : "Visits"}</p>
                        <p className="text-xl font-bold">{isLoading ? "—" : visitCount}</p>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Upcoming Appointments */}
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-base font-semibold flex items-center gap-2">
                        <CalendarDays className="h-4 w-4 text-primary" />
                        {isRTL ? "المواعيد القادمة" : "Upcoming Appointments"}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {isLoading ? (
                        <div className="space-y-2 py-2">
                          {[1, 2].map(i => (
                            <div key={i} className="h-14 bg-gray-100 rounded-lg animate-pulse" />
                          ))}
                        </div>
                      ) : upcoming.length === 0 ? (
                        <p className="text-sm text-gray-500 py-4 text-center">
                          {isRTL ? "لا توجد مواعيد قادمة." : "No upcoming appointments."}
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {upcoming.map((apt) => (
                            <div key={apt.id} className="p-3 rounded-lg bg-gray-50 space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="font-medium text-sm">{apt.doctorName ?? `Doctor #${apt.doctorId}`}</p>
                                  <p className="text-xs text-gray-500">
                                    {(isRTL ? apt.specialtyAr : apt.specialty) ?? ""}
                                    {apt.specialty || apt.specialtyAr ? " · " : ""}
                                    {apt.appointmentDate} · {apt.appointmentTime}
                                  </p>
                                </div>
                                 <Badge variant="outline" className={`${apt.status === "pending_patient_confirmation" || apt.status === "disputed" ? "text-amber-700 border-amber-200 bg-amber-50" : "text-[#D4A853] border-[#D4A853]/20 bg-[#D4A853]/5"} capitalize shrink-0`}>
                                  {apt.status === "confirmed"
                                    ? (isRTL ? "مؤكد" : "Confirmed")
                                    : apt.status === "pending"
                                    ? (isRTL ? "في الانتظار" : "Pending")
                                    : apt.status === "pending_patient_confirmation"
                                    ? (isRTL ? "بانتظار تأكيدك" : "Awaiting your confirmation")
                                     : apt.status === "disputed"
                                     ? (isRTL ? "قيد مراجعة التقرير" : "Report under review")
                                    : apt.status}
                                </Badge>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {apt.status === "pending_patient_confirmation" && (
                                  <Button
                                    size="sm"
                                    className="h-7 text-xs bg-[#D4A853] text-[#0F172A] hover:bg-[#c49a4a]"
                                    onClick={() => setDismissedVisitConfirmationId(null)}
                                  >
                                    {isRTL ? "تأكيد الزيارة" : "Confirm visit"}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-xs gap-1 text-blue-600 border-blue-200 hover:bg-blue-50"
                                  disabled={apt.status === "pending_patient_confirmation" || apt.status === "disputed"}
                                  onClick={() => { setEditApt(apt); setEditDate(apt.appointmentDate); setEditTime(apt.appointmentTime); }}
                                >
                                  <Pencil className="h-3 w-3" />
                                  {isRTL ? "تعديل" : "Edit"}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-xs gap-1 text-red-600 border-red-200 hover:bg-red-50"
                                  disabled={cancelMut.isPending || apt.status === "pending_patient_confirmation" || apt.status === "disputed"}
                                  onClick={() => cancelMut.mutate(apt.id)}
                                >
                                  <X className="h-3 w-3" />
                                  {isRTL ? "إلغاء" : "Cancel"}
                                </Button>
                                <Popover>
                                  <PopoverTrigger asChild>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 text-xs gap-1 text-emerald-600 border-emerald-200 hover:bg-emerald-50"
                                    >
                                      <CalendarPlus className="h-3 w-3" />
                                      {isRTL ? "أضف للتقويم" : "Add to Calendar"}
                                      <ChevronDown className="h-3 w-3 opacity-60" />
                                    </Button>
                                  </PopoverTrigger>
                                  <PopoverContent className="w-52 p-2" align="start">
                                    <p className="text-xs font-medium text-gray-500 px-2 pb-1">
                                      {isRTL ? "تنبيه قبل الموعد" : "Remind me before"}
                                    </p>
                                    {[
                                      { label: isRTL ? "بدون تنبيه" : "No reminder",  minutes: null },
                                      { label: isRTL ? "قبل ١٥ دقيقة" : "15 minutes",  minutes: 15 },
                                      { label: isRTL ? "قبل ٣٠ دقيقة" : "30 minutes",  minutes: 30 },
                                      { label: isRTL ? "قبل ساعة"     : "1 hour",       minutes: 60 },
                                      { label: isRTL ? "قبل ساعتين"   : "2 hours",      minutes: 120 },
                                      { label: isRTL ? "قبل يوم"      : "1 day",        minutes: 1440 },
                                    ].map(opt => (
                                      <button
                                        key={String(opt.minutes)}
                                        className="w-full text-left text-sm px-2 py-1.5 rounded hover:bg-gray-100 text-gray-700"
                                        onClick={() => addToCalendar(apt, opt.minutes)}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </PopoverContent>
                                </Popover>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Recent Medical Activity */}
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-base font-semibold flex items-center gap-2">
                        <Stethoscope className="h-4 w-4 text-primary" />
                        {isRTL ? "آخر النشاطات الطبية" : "Recent Medical Activity"}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {isLoading ? (
                        <div className="space-y-2 py-2">
                          {[1, 2].map(i => (
                            <div key={i} className="h-12 bg-gray-100 rounded-lg animate-pulse" />
                          ))}
                        </div>
                      ) : recentActivity.length === 0 ? (
                        <p className="text-sm text-gray-500 py-4 text-center">
                          {isRTL ? "لا يوجد نشاط سابق." : "No past activity yet."}
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {recentActivity.map((apt) => (
                            <div key={apt.id} className="flex items-start gap-3 p-3 rounded-lg hover:bg-gray-50 transition-colors">
                              <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center shrink-0 mt-0.5">
                                <Stethoscope className="h-4 w-4 text-gray-600" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="font-medium text-sm">
                                  {(isRTL ? apt.specialtyAr : apt.specialty) ?? (isRTL ? "استشارة" : "Consultation")}
                                </p>
                                <p className="text-xs text-gray-500">
                                  {apt.doctorName ?? `Doctor #${apt.doctorId}`} · {apt.appointmentDate}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>
              </>
            )}

            {/* ── Preferences View ── */}
            {activeView === "preferences" && (
              <PatientPreferencesView isRTL={isRTL} />
            )}

            {activeView === "wallet" && (
              <WalletTab isRTL={isRTL} />
            )}
          </div>
        </main>
      </div>
      {/* Edit Appointment Dialog */}
      <Dialog open={!!editApt} onOpenChange={(open) => { if (!open) setEditApt(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{isRTL ? "تعديل الموعد" : "Edit Appointment"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium">{isRTL ? "التاريخ" : "Date"}</Label>
              <Input
                type="date"
                value={editDate}
                min={today}
                onChange={e => setEditDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium">{isRTL ? "الوقت" : "Time"}</Label>
              <Input
                type="time"
                value={editTime.includes(":") && !editTime.includes("AM") && !editTime.includes("PM") ? editTime : ""}
                onChange={e => setEditTime(e.target.value)}
                placeholder={editTime}
              />
              {editTime && (editTime.includes("AM") || editTime.includes("PM")) && (
                <p className="text-xs text-gray-500">{isRTL ? "الوقت الحالي: " : "Current: "}{editTime}</p>
              )}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEditApt(null)}>
              {isRTL ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              disabled={!editDate || !editTime || editMut.isPending}
              onClick={() => editApt && editMut.mutate({ id: editApt.id, date: editDate, time: editTime })}
              className="bg-[#D4A853] text-[#0F172A] hover:bg-[#c49a4a]"
            >
              {editMut.isPending ? (isRTL ? "جاري الحفظ..." : "Saving...") : (isRTL ? "حفظ" : "Save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!pendingVisitConfirmation && dismissedVisitConfirmationId !== pendingVisitConfirmation?.id}
        onOpenChange={(open) => {
          if (!open && pendingVisitConfirmation) {
            setDismissedVisitConfirmationId(pendingVisitConfirmation.id);
          }
        }}
      >
        <DialogContent className="max-w-md" aria-describedby="visit-confirmation-description">
          <DialogHeader>
            <DialogTitle>{isRTL ? "تأكيد حضور الزيارة" : "Confirm your doctor visit"}</DialogTitle>
          </DialogHeader>
          <div id="visit-confirmation-description" className="space-y-3 py-2">
            <p className="text-sm text-gray-600">
              {isRTL
                ? `أكد حضورك لموعد ${pendingVisitConfirmation?.doctorName ?? "الطبيب"} وأنك دفعت للعيادة نقداً أو بالبطاقة.`
                : `Confirm that you attended your appointment with ${pendingVisitConfirmation?.doctorName ?? "the doctor"} and paid the clinic by cash or card.`}
            </p>
            {pendingVisitConfirmation && (
              <p className="text-xs text-gray-500">
                {pendingVisitConfirmation.appointmentDate} · {pendingVisitConfirmation.appointmentTime}
                {pendingVisitConfirmation.feeCharged != null ? ` · EGP ${pendingVisitConfirmation.feeCharged}` : ""}
              </p>
            )}
            <p className="text-xs text-gray-500">
              {isRTL
                ? "سيتم تسوية خصم المنصة بعد التأكيد. وستُضاف حصة الاسترداد النقدي إلى محفظتك بعد إرسال تقييم مؤهل."
                : "The platform deduction will be settled after confirmation. Your configured cashback share will be added to your wallet after an eligible review."}
            </p>
            {confirmVisitMut.isError && (
              <p role="alert" className="text-sm text-red-600">
                {confirmVisitMut.error instanceof Error
                  ? confirmVisitMut.error.message
                  : (isRTL ? "تعذر تأكيد الزيارة." : "Unable to confirm the visit.")}
              </p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => pendingVisitConfirmation && setDismissedVisitConfirmationId(pendingVisitConfirmation.id)}
            >
              {isRTL ? "لاحقاً" : "Later"}
            </Button>
            <Button
              disabled={!pendingVisitConfirmation || confirmVisitMut.isPending}
              onClick={() => pendingVisitConfirmation && confirmVisitMut.mutate(pendingVisitConfirmation.id)}
              className="bg-[#D4A853] text-[#0F172A] hover:bg-[#c49a4a]"
            >
              {confirmVisitMut.isPending
                ? (isRTL ? "جاري التأكيد..." : "Confirming...")
                : (isRTL ? "تأكيد الزيارة" : "Confirm visit")}
            </Button>
            <Button
              variant="outline"
              disabled={!pendingVisitConfirmation || confirmVisitMut.isPending || reportDisputeMut.isPending}
              onClick={() => {
                if (!pendingVisitConfirmation) return;
                setDismissedVisitConfirmationId(pendingVisitConfirmation.id);
                setDisputeReason("did_not_attend");
                setDisputeExplanation("");
                reportDisputeMut.reset();
                setDisputeOpen(true);
              }}
              className="border-red-200 text-red-700 hover:bg-red-50"
            >
              {isRTL ? "الإبلاغ عن مشكلة" : "Report a problem"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={disputeOpen} onOpenChange={(open) => { if (!open && !reportDisputeMut.isPending) setDisputeOpen(false); }}>
        <DialogContent className="max-w-md" aria-describedby="visit-dispute-description">
          <DialogHeader>
            <DialogTitle>{isRTL ? "الإبلاغ عن الزيارة" : "Report this visit"}</DialogTitle>
          </DialogHeader>
          <div id="visit-dispute-description" className="space-y-4 py-2">
            <p className="text-sm text-gray-600">
              {isRTL
                ? "لن تتم تسوية أي عمولة أو كاش باك أثناء مراجعة التقرير."
                : "No commission or cashback will be settled while your report is reviewed."}
            </p>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{isRTL ? "ما المشكلة؟" : "What happened?"}</legend>
              <label className="flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm">
                <input
                  type="radio"
                  name="visit-dispute-reason"
                  checked={disputeReason === "did_not_attend"}
                  onChange={() => setDisputeReason("did_not_attend")}
                />
                {isRTL ? "لم أحضر الزيارة" : "I did not attend the visit"}
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm">
                <input
                  type="radio"
                  name="visit-dispute-reason"
                  checked={disputeReason === "did_not_pay"}
                  onChange={() => setDisputeReason("did_not_pay")}
                />
                {isRTL ? "لم أدفع للعيادة" : "I did not pay the clinic"}
              </label>
            </fieldset>
            <div className="space-y-1.5">
              <Label htmlFor="visit-dispute-explanation">
                {isRTL ? "شرح إضافي (اختياري)" : "Additional details (optional)"}
              </Label>
              <textarea
                id="visit-dispute-explanation"
                value={disputeExplanation}
                onChange={(event) => setDisputeExplanation(event.target.value)}
                maxLength={1000}
                rows={3}
                className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            {reportDisputeMut.isError && (
              <p role="alert" className="text-sm text-red-600">
                {reportDisputeMut.error instanceof Error
                  ? reportDisputeMut.error.message
                  : (isRTL ? "تعذر إرسال التقرير." : "Unable to submit the report.")}
              </p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={reportDisputeMut.isPending} onClick={() => setDisputeOpen(false)}>
              {isRTL ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              disabled={!pendingVisitConfirmation || reportDisputeMut.isPending}
              onClick={() => pendingVisitConfirmation && reportDisputeMut.mutate({
                id: pendingVisitConfirmation.id,
                reason: disputeReason,
                explanation: disputeExplanation.trim(),
              })}
              className="bg-red-700 text-white hover:bg-red-800"
            >
              {reportDisputeMut.isPending
                ? (isRTL ? "جارٍ الإرسال..." : "Submitting...")
                : (isRTL ? "إرسال التقرير" : "Submit report")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={reviewOpen && !!reviewEligibility} onOpenChange={(open) => {
        if (!open) {
          setReviewOpen(false);
          if (reviewEligibility) setDismissedReviewId(reviewEligibility.appointmentId);
        }
      }}>
        <DialogContent className="max-w-md" aria-describedby="review-dialog-description">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Star className="h-5 w-5 text-[#D4A853] fill-[#D4A853]" />
              {isRTL ? "قيّم زيارتك واحصل على كاش باك" : "Review your visit and get cashback"}
            </DialogTitle>
          </DialogHeader>
          <div id="review-dialog-description" className="space-y-4 py-2">
            <p className="text-sm text-gray-600">
              {isRTL ? `شاركنا رأيك عن موعدك مع د. ${reviewEligibility?.doctorName} واحصل على ${reviewEligibility?.cashbackAmount} جنيه مصري في محفظتك.` : `Rate your appointment with Dr. ${reviewEligibility?.doctorName} and receive exactly EGP ${reviewEligibility?.cashbackAmount} cashback in your wallet.`}
            </p>
            <div className="space-y-2">
              <Label id="review-rating-label">{isRTL ? "التقييم (مطلوب)" : "Rating (required)"}</Label>
              <div className="flex gap-1" role="radiogroup" aria-labelledby="review-rating-label">
                {[1, 2, 3, 4, 5].map(value => (
                  <button key={value} type="button" role="radio" aria-checked={reviewRating === value} aria-label={`${value} ${isRTL ? "نجوم" : "stars"}`} onClick={() => setReviewRating(value)} className="p-1 focus-visible:ring-2 rounded">
                    <Star className={`h-7 w-7 ${value <= reviewRating ? "text-[#D4A853] fill-[#D4A853]" : "text-gray-300"}`} />
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="review-text">{isRTL ? "مراجعتك (اختياري)" : "Your review (optional)"}</Label>
              <textarea id="review-text" value={reviewText} onChange={e => setReviewText(e.target.value)} maxLength={2000} rows={4} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-none" placeholder={isRTL ? "اكتب تجربتك..." : "Write about your experience..."} />
            </div>
            {reviewMut.isError && <p role="alert" className="text-sm text-red-600">{reviewMut.error instanceof Error ? reviewMut.error.message : (isRTL ? "تعذر إرسال التقييم." : "Unable to submit review.")}</p>}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setReviewOpen(false); if (reviewEligibility) setDismissedReviewId(reviewEligibility.appointmentId); }}>{isRTL ? "لاحقاً" : "Later"}</Button>
            <Button disabled={reviewRating < 1 || reviewMut.isPending} onClick={() => reviewMut.mutate()} className="bg-[#D4A853] text-[#0F172A] hover:bg-[#c49a4a]">
              {reviewMut.isPending ? (isRTL ? "جاري الإرسال..." : "Submitting...") : (isRTL ? "إرسال التقييم" : "Submit review")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Layout>
  );
}

function PatientPreferencesView({ isRTL }: { isRTL: boolean }) {
  const { setLang } = useLanguage();
  const qc = useQueryClient();

  const { data: prefs, isLoading } = useQuery({
    queryKey: ["preferences"],
    queryFn: getPreferences,
  });

  const [form, setForm] = useState<Partial<UserPreferences>>({});
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (prefs) setForm(prefs);
  }, [prefs]);

  const mut = useMutation({
    mutationFn: updatePreferences,
    onSuccess: (updated) => {
      qc.setQueryData(["preferences"], updated);
      if (updated.siteLanguage) setLang(updated.siteLanguage);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    },
  });

  const current = { ...prefs, ...form };

  function LangRadio({ field, label, labelAr }: { field: "siteLanguage" | "notificationLanguage"; label: string; labelAr: string }) {
    return (
      <div className="space-y-2">
        <Label className="text-sm font-semibold text-gray-700">{isRTL ? labelAr : label}</Label>
        <div className="flex gap-3">
          {(["en", "ar"] as const).map(v => (
            <button
              key={v}
              type="button"
              onClick={() => setForm(f => ({ ...f, [field]: v }))}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm font-medium transition-all ${
                current[field] === v
                  ? "border-primary bg-primary/5 text-primary"
                  : "border-gray-200 text-gray-600 hover:border-gray-300"
              }`}
            >
              <span className="text-base">{v === "en" ? "🇬🇧" : "🇪🇬"}</span>
              {v === "en" ? (isRTL ? "الإنجليزية" : "English") : (isRTL ? "العربية" : "Arabic")}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (isLoading) return <div className="py-12 text-center text-gray-400">{isRTL ? "جاري التحميل..." : "Loading..."}</div>;

  return (
    <div className="max-w-xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{isRTL ? "إعدادات الحساب" : "Account Preferences"}</h1>
        <p className="text-gray-500 text-sm mt-1">{isRTL ? "خصّص تجربتك وخيارات الإشعارات." : "Customize your experience and notification options."}</p>
      </div>

      <div className="space-y-6">
        {/* Site Language */}
        <Card className="border-0 shadow-sm shadow-gray-200/60">
          <CardHeader className="pb-3 border-b bg-gray-50/50 rounded-t-xl">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-gray-700">
              <Globe className="h-4 w-4 text-primary" />
              {isRTL ? "لغة الموقع" : "Site Language"}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <LangRadio field="siteLanguage" label="Display language" labelAr="لغة العرض" />
          </CardContent>
        </Card>

        {/* Notification Settings */}
        <Card className="border-0 shadow-sm shadow-gray-200/60">
          <CardHeader className="pb-3 border-b bg-gray-50/50 rounded-t-xl">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-gray-700">
              <Bell className="h-4 w-4 text-primary" />
              {isRTL ? "إعدادات الإشعارات" : "Notification Settings"}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4 space-y-5">
            <LangRadio field="notificationLanguage" label="Email notification language" labelAr="لغة إشعارات البريد الإلكتروني" />

            <div className="space-y-2">
              <Label className="text-sm font-semibold text-gray-700">{isRTL ? "طرق الإشعار" : "Notification Methods"}</Label>
              <div className="space-y-2.5">
                {([
                  { key: "notifyViaEmail" as const, icon: <Mail className="h-4 w-4" />, label: "Email", labelAr: "بريد إلكتروني", note: "", noteAr: "" },
                  { key: "notifyViaSms" as const, icon: <MessageSquare className="h-4 w-4" />, label: "SMS", labelAr: "رسالة قصيرة", note: "coming soon", noteAr: "قريباً" },
                  { key: "notifyViaWhatsApp" as const, icon: <Bell className="h-4 w-4" />, label: "WhatsApp", labelAr: "واتساب", note: "coming soon", noteAr: "قريباً" },
                ] as const).map(m => (
                  <label
                    key={m.key}
                    className="flex items-center gap-3 p-3 rounded-lg border border-gray-100 hover:bg-gray-50 cursor-pointer transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={!!(current[m.key])}
                      onChange={e => setForm(f => ({ ...f, [m.key]: e.target.checked }))}
                      className="accent-primary h-4 w-4"
                    />
                    <span className="text-gray-500">{m.icon}</span>
                    <span className="text-sm font-medium text-gray-700">{isRTL ? m.labelAr : m.label}</span>
                    {m.note && <span className="text-xs text-gray-400 italic ms-auto">{isRTL ? m.noteAr : m.note}</span>}
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-sm font-semibold text-gray-700">{isRTL ? "إشعارات المتصفح" : "Browser Notifications"}</Label>
              <div className="space-y-2.5">
                {([
                  {
                    key: "pushNewPosts" as const,
                    label: "New posts from followed doctors",
                    labelAr: "المنشورات الجديدة من الأطباء الذين تتابعهم",
                  },
                  {
                    key: "pushAppointmentReminders" as const,
                    label: "Appointment reminders",
                    labelAr: "تذكيرات المواعيد",
                  },
                  {
                    key: "pushReviewRequests" as const,
                    label: "Review reminders",
                    labelAr: "تذكيرات التقييم",
                  },
                  {
                    key: "pushWalletAlerts" as const,
                    label: "Wallet alerts",
                    labelAr: "تنبيهات المحفظة",
                  },
                ]).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center gap-3 p-3 rounded-lg border border-gray-100 hover:bg-gray-50 cursor-pointer transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={current[item.key] !== false}
                      onChange={(e) => setForm((f) => ({ ...f, [item.key]: e.target.checked }))}
                      className="accent-primary h-4 w-4"
                    />
                    <span className="text-sm font-medium text-gray-700">{isRTL ? item.labelAr : item.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Save */}
        <div className="flex items-center gap-3">
          <Button
            onClick={() => mut.mutate(form)}
            disabled={mut.isPending}
            className="min-w-[120px]"
          >
            {mut.isPending ? (isRTL ? "جاري الحفظ..." : "Saving...") : (isRTL ? "حفظ التغييرات" : "Save Changes")}
          </Button>
          {saved && <span className="text-sm text-green-600 font-medium">{isRTL ? "✓ تم الحفظ" : "✓ Saved"}</span>}
          {mut.isError && <span className="text-sm text-red-500">{isRTL ? "حدث خطأ" : "Failed to save"}</span>}
        </div>
      </div>
    </div>
  );
}
