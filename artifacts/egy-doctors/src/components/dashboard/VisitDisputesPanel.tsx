import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { getAppointments, resolveAppointmentVisitDispute, type ApiAppointment } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";

type Resolution = "patient_report_accepted" | "visit_and_payment_confirmed";

export function VisitDisputesPanel({ isRTL }: { isRTL: boolean }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [selected, setSelected] = useState<ApiAppointment | null>(null);
  const [resolution, setResolution] = useState<Resolution>("patient_report_accepted");
  const [notes, setNotes] = useState("");

  const { data: appointments = [], isLoading, isError } = useQuery({
    queryKey: ["appointment-disputes", user?.id],
    queryFn: () => getAppointments(),
    enabled: !!user?.id,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
  });
  const disputes = appointments.filter((appointment) => appointment.status === "disputed");
  const resolvedDisputes = appointments
    .filter((appointment) => appointment.visitDisputeResolvedAt && appointment.visitDisputeResolution)
    .sort((a, b) => (b.visitDisputeResolvedAt ?? "").localeCompare(a.visitDisputeResolvedAt ?? ""))
    .slice(0, 20);

  const resolveMutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error("Select a reported visit first");
      return resolveAppointmentVisitDispute(selected.id, {
        resolution,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
    },
    onSuccess: async () => {
      setSelected(null);
      setNotes("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["appointment-disputes"] }),
        queryClient.invalidateQueries({ queryKey: ["appointments"] }),
        queryClient.invalidateQueries({ queryKey: ["patient-appointments"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/wallet"] }),
        queryClient.invalidateQueries({ queryKey: ["wallet"] }),
      ]);
    },
  });

  const openResolution = (appointment: ApiAppointment, outcome: Resolution) => {
    setSelected(appointment);
    setResolution(outcome);
    setNotes("");
    resolveMutation.reset();
  };

  return (
    <>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            {isRTL ? "تقارير الزيارات للمراجعة" : "Visit reports to review"}
            <Badge variant="outline" className="ms-auto">{disputes.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="py-4 text-center text-sm text-gray-500">{isRTL ? "جارٍ التحميل..." : "Loading reports..."}</p>
          ) : isError ? (
            <p role="alert" className="py-4 text-center text-sm text-red-600">
              {isRTL ? "تعذر تحميل تقارير الزيارات." : "Unable to load visit reports."}
            </p>
          ) : disputes.length === 0 ? (
            <p className="py-4 text-center text-sm text-gray-500">
              {isRTL ? "لا توجد تقارير مفتوحة." : "There are no open reports."}
            </p>
          ) : (
            <div className="space-y-3">
              {disputes.map((appointment) => (
                <div key={appointment.id} className="rounded-lg border border-amber-200 bg-amber-50/50 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900">
                        {appointment.patientName} · {appointment.doctorName ?? `Doctor #${appointment.doctorId}`}
                      </p>
                      <p className="mt-1 text-xs text-gray-600">
                        {appointment.appointmentDate} · {appointment.appointmentTime}
                        {appointment.feeCharged != null ? ` · EGP ${appointment.feeCharged}` : ""}
                      </p>
                    </div>
                    <Badge variant="outline" className="border-amber-300 bg-white text-amber-800">
                      {appointment.visitDisputeReason === "did_not_attend"
                        ? (isRTL ? "المريض لم يحضر" : "Patient says they did not attend")
                        : (isRTL ? "المريض لم يدفع" : "Patient says they did not pay")}
                    </Badge>
                  </div>
                  {appointment.visitDisputeExplanation && (
                    <p className="mt-3 whitespace-pre-wrap rounded bg-white/80 p-3 text-sm text-gray-700">
                      {appointment.visitDisputeExplanation}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-amber-300 text-amber-900"
                      onClick={() => openResolution(appointment, "patient_report_accepted")}
                    >
                      {isRTL ? "قبول التقرير وإغلاق الموعد" : "Accept report and close visit"}
                    </Button>
                    <Button
                      size="sm"
                      className="bg-[#D4A853] text-[#0F172A] hover:bg-[#C49A48]"
                      onClick={() => openResolution(appointment, "visit_and_payment_confirmed")}
                    >
                      {isRTL ? "تأكيد الحضور والدفع" : "Confirm attendance and payment"}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {resolvedDisputes.length > 0 && (
            <div className="mt-6 border-t pt-4">
              <h3 className="mb-3 text-sm font-semibold text-gray-800">
                {isRTL ? "تقارير تمت مراجعتها مؤخراً" : "Recently resolved reports"}
              </h3>
              <div className="space-y-2">
                {resolvedDisputes.map((appointment) => (
                  <div key={appointment.id} className="rounded-md bg-gray-50 p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-gray-800">
                        {appointment.patientName} · {appointment.doctorName ?? `Doctor #${appointment.doctorId}`}
                      </span>
                      <Badge variant="outline" className={appointment.visitDisputeResolution === "patient_report_accepted"
                        ? "border-amber-300 text-amber-800"
                        : "border-green-300 text-green-800"}>
                        {appointment.visitDisputeResolution === "patient_report_accepted"
                          ? (isRTL ? "تم قبول تقرير المريض" : "Patient report accepted")
                          : (isRTL ? "تم تأكيد الزيارة والدفع" : "Visit and payment confirmed")}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-gray-500">
                      {appointment.appointmentDate} · {appointment.appointmentTime}
                      {appointment.visitDisputeResolvedAt
                        ? ` · ${new Date(appointment.visitDisputeResolvedAt).toLocaleString(isRTL ? "ar-EG" : "en-GB")}`
                        : ""}
                      {appointment.visitDisputeResolvedBy
                        ? ` · ${isRTL ? "بواسطة الموظف" : "Resolved by staff"} #${appointment.visitDisputeResolvedBy}`
                        : ""}
                    </p>
                    {appointment.visitDisputeResolutionNotes && (
                      <p className="mt-2 whitespace-pre-wrap text-xs text-gray-700">
                        {appointment.visitDisputeResolutionNotes}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!selected} onOpenChange={(open) => { if (!open && !resolveMutation.isPending) setSelected(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{isRTL ? "تسجيل نتيجة مراجعة الزيارة" : "Record the review outcome"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-gray-600">
              {resolution === "patient_report_accepted"
                ? (isRTL
                  ? "سيُغلق الموعد دون تحصيل عمولة أو تحويل كاش باك. إذا كان هناك دفع بالبطاقة، سيبدأ طلب استرداده."
                  : "The visit will close without commission or cashback settlement. Any card payment will be sent for refund.")
                : (isRTL
                  ? "سيتم تأكيد الزيارة وتسوية الدفع وفقاً لقواعد العمولة والاسترداد النقدي المعتادة."
                  : "The visit will be confirmed and settled using the usual commission and cashback rules.")}
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="visit-dispute-resolution-notes">
                {isRTL ? "ملاحظات المراجعة (اختياري)" : "Review notes (optional)"}
              </Label>
              <textarea
                id="visit-dispute-resolution-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={1000}
                rows={3}
                className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            {resolveMutation.isError && (
              <p role="alert" className="text-sm text-red-600">
                {resolveMutation.error instanceof Error
                  ? resolveMutation.error.message
                  : (isRTL ? "تعذر حفظ نتيجة المراجعة." : "Unable to save the review outcome.")}
              </p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={resolveMutation.isPending} onClick={() => setSelected(null)}>
              {isRTL ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              disabled={!selected || resolveMutation.isPending}
              onClick={() => resolveMutation.mutate()}
              className={resolution === "patient_report_accepted"
                ? "bg-amber-700 text-white hover:bg-amber-800"
                : "bg-[#D4A853] text-[#0F172A] hover:bg-[#C49A48]"}
            >
              {resolveMutation.isPending
                ? (isRTL ? "جارٍ الحفظ..." : "Saving...")
                : (isRTL ? "تأكيد النتيجة" : "Confirm outcome")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
