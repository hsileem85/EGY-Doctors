import React, { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Globe, Palette, FileText, CheckCircle, XCircle, Loader2, Save, Image as ImageIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { getBranding, updateBranding, requestDomainVerification, confirmDomainVerification, requestTenantUploadUrl, finalizeTenantUpload, type BrandingData, type TenantSettings } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { BrandingPreview } from "./BrandingPreview";

export function BrandingTab({ isRTL }: { isRTL: boolean }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: branding, isLoading } = useQuery({
    queryKey: ["medicalCenterBranding"],
    queryFn: getBranding,
  });

  const updateMut = useMutation({
    mutationFn: updateBranding,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["medicalCenterBranding"] });
      queryClient.invalidateQueries({ queryKey: ["tenantContext"] });
      toast({
        title: isRTL ? "تم الحفظ" : "Saved",
        description: isRTL ? "تم حفظ إعدادات العلامة التجارية بنجاح." : "Branding settings saved successfully.",
      });
    },
    onError: (err: Error) => {
      toast({
        title: isRTL ? "خطأ" : "Error",
        description: err.message,
        variant: "destructive",
      });
    }
  });

  const requestDomainMut = useMutation({
    mutationFn: (domain: string) => requestDomainVerification(domain),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["medicalCenterBranding"] });
      setPendingDnsToken({ 
        txtName: res.dns?.txtName || (res.domain.includes("_egy-doctors.") ? res.domain : `_egy-doctors.${res.domain}`), 
        txtValue: res.dns?.txtValue || res.verificationToken || "",
        instructions: res.instructions
      });
      toast({
        title: isRTL ? "تم الطلب" : "Requested",
        description: res.verified
          ? (isRTL ? "تم التحقق من الملكية بالفعل. راجع خطوات التفعيل أدناه." : "Ownership is already verified. Review the activation steps below.")
          : (isRTL ? "يرجى إعداد سجلات DNS الخاصة بك." : "Please set up your DNS records."),
      });
    },
    onError: (err: Error) => {
      toast({
        title: isRTL ? "خطأ" : "Error",
        description: err.message,
        variant: "destructive",
      });
    }
  });

  const confirmDomainMut = useMutation({
    mutationFn: ({ domain, token }: { domain: string, token: string }) => confirmDomainVerification(domain, token),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["medicalCenterBranding"] });
      toast({
        title: isRTL ? "تم التحقق" : "Verified",
        description: res.verified ? (isRTL ? "تم التحقق من النطاق بنجاح." : "Domain verified successfully.") : "Pending",
        variant: res.verified ? "default" : "destructive",
      });
    },
    onError: (err: Error) => {
      toast({
        title: isRTL ? "خطأ" : "Error",
        description: err.message,
        variant: "destructive",
      });
    }
  });

  const [formData, setFormData] = useState<Partial<BrandingData>>({});
  const [previewUrls, setPreviewUrls] = useState<{ logoUrl?: string; faviconUrl?: string; fontHeadingUrl?: string; fontBodyUrl?: string }>({});
  const [domainInput, setDomainInput] = useState("");
  const [pendingDnsToken, setPendingDnsToken] = useState<{ txtName: string; txtValue: string; instructions?: string } | null>(null);

  useEffect(() => {
    if (branding) {
      setFormData(branding);
      setDomainInput(branding.customDomain || "");
      setPendingDnsToken(branding.domainVerification ? {
        txtName: branding.domainVerification.dnsName,
        txtValue: branding.domainVerification.dnsValue || "",
      } : null);
      setPreviewUrls({
        logoUrl: branding.branding?.logoUrl || undefined,
        faviconUrl: branding.branding?.faviconUrl || undefined,
        fontHeadingUrl: branding.branding?.fontHeadingUrl || undefined,
        fontBodyUrl: branding.branding?.fontBodyUrl || undefined,
      });
    }
  }, [branding]);

  const handleSettingsChange = (field: keyof TenantSettings, value: any) => {
    setFormData((prev) => ({
      ...prev,
      tenantSettings: {
        ...(prev.tenantSettings || {}),
        [field]: value
      }
    }));
  };

  const handleContactChange = (field: string, value: string) => {
    const contact = { ...(formData.tenantSettings?.contact || {}) };
    if (value.trim()) (contact as Record<string, string>)[field] = value;
    else delete (contact as Record<string, string>)[field];
    setFormData((prev) => ({
      ...prev,
      tenantSettings: {
        ...(prev.tenantSettings || {}),
        contact,
      }
    }));
  };

  const handleSave = () => {
    if (formData.tenantSettings) {
      updateMut.mutate(formData.tenantSettings);
    }
  };

  const [uploadingField, setUploadingField] = useState<"logoPath" | "faviconPath" | null>(null);

  const handleFileUpload = async (field: "logoPath" | "faviconPath", file: File) => {
    setUploadingField(field);
    try {
      const kind = field === "logoPath" ? "logo" : "favicon";
      const { id, uploadURL } = await requestTenantUploadUrl({
        kind,
        size: file.size,
        contentType: file.type,
      });

      const uploadRes = await fetch(uploadURL, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });

      if (!uploadRes.ok) throw new Error("Upload failed to GCS");

      const finalRes = await finalizeTenantUpload(id);

      handleSettingsChange(field, finalRes.objectPath);
      setPreviewUrls(prev => ({
        ...prev,
        [field === "logoPath" ? "logoUrl" : "faviconUrl"]: finalRes.publicUrl
      }));
      toast({
        title: isRTL ? "تم الرفع" : "Uploaded",
        description: isRTL ? "تم رفع الملف بنجاح." : "File uploaded successfully.",
      });
    } catch (err: any) {
      toast({
        title: isRTL ? "فشل الرفع" : "Upload Failed",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setUploadingField(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20 text-gray-400">
        <Loader2 className="h-6 w-6 animate-spin me-2" />
        {isRTL ? "جار التحميل..." : "Loading..."}
      </div>
    );
  }

  const settings = formData.tenantSettings || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{isRTL ? "العلامة التجارية والواجهة" : "Branding & White Label"}</h1>
          <p className="text-gray-500 text-sm mt-1">
            {isRTL ? "إدارة هوية مركزك وتخصيص تجربة مرضاك" : "Manage your center's identity and customize patient experience"}
          </p>
        </div>
        <div className="flex gap-2">
          {formData.slug && (
            <Button variant="outline" asChild>
              <a href={`${import.meta.env.BASE_URL.replace(/\/$/, "")}/t/${encodeURIComponent(formData.slug)}`} target="_blank" rel="noopener noreferrer">
                <Globe className="h-4 w-4 me-2" />
                {isRTL ? "معاينة الواجهة" : "Preview Portal"}
              </a>
            </Button>
          )}
          <Button onClick={handleSave} disabled={updateMut.isPending} className="min-w-24">
            {updateMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 me-2" />}
            {isRTL ? "حفظ التغييرات" : "Save Changes"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card className="border-gray-200 shadow-sm">
            <CardHeader className="border-b bg-gray-50/50 pb-4">
              <CardTitle className="text-base flex items-center gap-2">
                <Globe className="h-4 w-4 text-primary" />
                {isRTL ? "الرابط والنطاق" : "URL & Domain"}
              </CardTitle>
              <CardDescription>
                {isRTL ? "إعداد رابط مخصص للمركز الخاص بك" : "Set up a custom URL for your center"}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6 space-y-5">
              <div>
                <Label className="text-xs text-gray-600 mb-1.5 block">{isRTL ? "رابط بوابة المستشفى" : "Hospital Portal Link"}</Label>
                <div className="flex rounded-md shadow-sm">
                  <span className="inline-flex items-center px-3 rounded-s-md border border-e-0 border-gray-300 bg-gray-50 text-gray-500 sm:text-sm">
                    egydoctors.com/t/
                  </span>
                  <Input
                    value={formData.slug || ""}
                    disabled
                    className="rounded-s-none focus-visible:z-10 bg-gray-50"
                  />
                </div>
                <p className="text-[10px] text-gray-500 mt-1">{isRTL ? "يُنشأ من اسم المستشفى ويبقى ثابتاً للحفاظ على الروابط المشتركة." : "Generated from the hospital name and kept stable so shared links continue working."}</p>
              </div>

              <div className="pt-2 border-t">
                <Label className="text-xs text-gray-600 mb-1.5 block">{isRTL ? "النطاق الخاص (اختياري)" : "Custom Domain (Optional)"}</Label>
                <div className="flex gap-2 mb-2">
                  <Input
                    value={domainInput}
                    onChange={(e) => setDomainInput(e.target.value.toLowerCase())}
                    placeholder="portal.myhospital.com"
                  />
                  <Button 
                    variant="secondary"
                    disabled={!domainInput.trim() || requestDomainMut.isPending || domainInput.trim() === formData.customDomain}
                    onClick={() => {
                      if (formData.customDomain && !window.confirm(isRTL
                        ? "سيؤدي تغيير النطاق إلى استبدال النطاق الحالي وإعادة التحقق من الملكية. هل تريد المتابعة؟"
                        : "Changing the domain replaces your current domain and resets ownership verification. Continue?")) return;
                      requestDomainMut.mutate(domainInput.trim());
                    }}
                  >
                    {formData.customDomain ? (isRTL ? "تغيير النطاق" : "Change Domain") : (isRTL ? "طلب ربط" : "Request")}
                  </Button>
                </div>
                
                {formData.customDomain && (
                  <div className="p-3 bg-gray-50 rounded-lg text-sm border space-y-3">
                    <div className="flex flex-wrap gap-3 items-center justify-between">
                      <div className="flex items-center gap-2">
                        {formData.customDomainVerified ? (
                          <CheckCircle className="h-4 w-4 text-green-600" />
                        ) : (
                          <XCircle className="h-4 w-4 text-amber-500" />
                        )}
                        <span className="font-medium text-gray-700">
                          {formData.customDomainVerified 
                            ? (isRTL ? "تم التحقق من الملكية" : "Ownership verified")
                            : (isRTL ? "في انتظار التحقق" : "Pending verification")}
                        </span>
                      </div>
                      {!formData.customDomainVerified && (
                        <div className="flex gap-2">
                          <Input 
                            placeholder={isRTL ? "أدخل الرمز للتحقق" : "Enter token to verify"}
                            className="h-8 text-xs w-40"
                            value={pendingDnsToken?.txtValue || ""}
                            onChange={(e) => setPendingDnsToken(prev => ({ 
                              txtName: prev?.txtName || formData.domainVerification?.dnsName || "", 
                              txtValue: e.target.value,
                              instructions: prev?.instructions
                            }))}
                          />
                          <Button 
                            variant="outline" size="sm" className="h-8 text-xs"
                            onClick={() => confirmDomainMut.mutate({ domain: formData.customDomain!, token: pendingDnsToken?.txtValue || "" })}
                            disabled={confirmDomainMut.isPending || !pendingDnsToken?.txtValue}
                          >
                            {confirmDomainMut.isPending ? "..." : (isRTL ? "تحقق الآن" : "Verify Now")}
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <a
                        href={`https://${formData.customDomain}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center rounded-md border bg-white px-3 py-2 text-xs font-medium"
                      >
                        {isRTL ? "فتح رابط البوابة" : "Open Portal URL"} ↗
                      </a>
                    </div>
                    <p className="text-xs text-gray-500">
                      {isRTL
                        ? "إثبات الملكية لا يعني تفعيل البوابة. يبقى الرابط غير متاح حتى إكمال خطوة النشر وDNS أدناه."
                        : "Ownership verification does not confirm the portal is live. The URL may not open until Publishing and DNS setup below are completed."}
                    </p>

                    {formData.customDomain && (
                      <div className="bg-white p-4 rounded border border-gray-200 text-xs text-gray-700 space-y-4">
                        <p className="font-semibold text-gray-900">{isRTL ? "خطوات ربط النطاق الخاص:" : "Domain Setup Steps:"}</p>
                        
                        <div className="space-y-3">
                          <div>
                            <span className="font-bold text-primary">1. {isRTL ? "إثبات الملكية (TXT Record)" : "Verify Ownership (TXT Record)"}</span>
                            <div className="mt-1 bg-gray-50 p-2 rounded font-mono break-all border">
                              <div><strong>Type:</strong> TXT</div>
                              <div><strong>Name:</strong> {pendingDnsToken?.txtName || formData.domainVerification?.dnsName}</div>
                              <div>
                                <strong>Value:</strong>{" "}
                                {pendingDnsToken?.txtValue ? (
                                  <span className="bg-white border px-1 py-0.5 rounded font-bold text-gray-800">{pendingDnsToken.txtValue}</span>
                                ) : (
                                  <span className="text-gray-500">
                                    {formData.customDomainVerified
                                      ? (isRTL ? "تم التحقق سابقاً. الإصدارات القديمة لم تحتفظ بقيمة السجل. لا تحتاج إلى طلب جديد؛ تابع الخطوة 3." : "Previously verified. Older versions did not retain this record value. No new request is needed; continue to step 3.")
                                      : (isRTL ? "القيمة غير متاحة. استخدم الرمز الذي تم إصداره لهذا الطلب." : "Record value unavailable. Use the token originally issued for this request.")}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div>
                            <span className="font-bold text-primary">2. {isRTL ? "تحقق من ملكية النطاق" : "Verify Domain Ownership"}</span>
                            {formData.customDomainVerified && (
                              <p className="mt-1 font-semibold text-green-700">
                                {isRTL ? "مكتمل — لا حاجة لإعادة الطلب أو التحقق." : "Complete — no new request or verification is needed."}
                              </p>
                            )}
                            <p className="mt-1 text-gray-600">
                              {isRTL
                                ? "بعد نشر سجل TXT، انتظر انتشار DNS ثم اضغط «تحقق الآن». لا تضف سجل CNAME إلى عنوان replit.dev."
                                : "After publishing the TXT record, wait for DNS propagation and select “Verify Now.” Do not add a CNAME pointing to a replit.dev address."}
                            </p>
                          </div>

                          <div>
                            <span className="font-bold text-primary">3. {isRTL ? "تفعيل النطاق وشهادة الأمان" : "Activate Domain & TLS"}</span>
                            <ol className="mt-3 list-decimal ps-5 space-y-2 text-gray-700">
                              <li>{isRTL ? "مسؤول مشروع Replit: افتح أداة Publishing ثم Domains." : "Replit project owner: open the Publishing tool, then Domains."}</li>
                              <li>
                                {isRTL ? "اختر ربط نطاق موجود وأدخل هذا النطاق بالضبط: " : "Choose to connect an existing domain and enter this exact domain: "}
                                <code className="font-semibold break-all" dir="ltr">{formData.customDomain}</code>
                              </li>
                              <li>{isRTL ? "انسخ سجلي A وTXT اللذين تعرضهما Replit وأرسلهما إلى مسؤول DNS للمستشفى." : "Copy the A and TXT records shown by Replit and give them to the hospital's DNS administrator."}</li>
                              <li>{isRTL ? "مسؤول DNS: أضف السجلين بالقيم والأسماء المحددة. سجل Replit TXT منفصل عن سجل _egy-doctors أعلاه؛ لا تستبدله به." : "DNS administrator: add both records using the exact names and values. Replit's TXT record is separate from the _egy-doctors record above; do not replace one with the other."}</li>
                              <li>{isRTL ? "انتظر حتى تعرض Replit أن النطاق متصل وشهادة HTTPS جاهزة، ثم افتح رابط البوابة." : "Wait until Replit shows the domain connected and HTTPS ready, then open the portal URL."}</li>
                            </ol>
                            <p className="mt-3 rounded bg-amber-50 p-2 text-amber-800">
                              {isRTL
                                ? "لا يستطيع زر «تحقق الآن» إكمال هذه الخطوة. تتم داخل حساب مالك مشروع Replit، وليس من لوحة المستشفى."
                                : "“Verify Now” cannot complete this step. It must be done in the Replit project owner's account, not from the hospital dashboard."}
                            </p>
                          </div>

                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="border-gray-200 shadow-sm">
            <CardHeader className="border-b bg-gray-50/50 pb-4">
              <CardTitle className="text-base flex items-center gap-2">
                <Palette className="h-4 w-4 text-primary" />
                {isRTL ? "الهوية البصرية" : "Visual Identity"}
              </CardTitle>
              <CardDescription>
                {isRTL ? "اختر لون علامتك وأسلوباً جاهزاً وسنتولى الباقي" : "Choose one brand color and a ready-made style—we handle the rest"}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6 space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs text-gray-600 mb-1.5 block">{isRTL ? "الشعار الأساسي" : "Primary Logo"}</Label>
                  <div className="border-2 border-dashed border-gray-200 rounded-lg p-4 text-center hover:bg-gray-50 transition-colors relative group">
                    {previewUrls.logoUrl ? (
                      <div className="flex flex-col items-center">
                        <img src={previewUrls.logoUrl} alt="Logo" className="h-12 object-contain mb-2" />
                        <span className="text-[10px] text-gray-500">{isRTL ? "انقر لتغيير الشعار" : "Click to change"}</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center py-2">
                        <ImageIcon className="h-6 w-6 text-gray-300 mb-1" />
                        <span className="text-xs text-gray-500">{isRTL ? "رفع الشعار" : "Upload Logo"}</span>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/png, image/jpeg, image/webp"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      onChange={(e) => {
                        if (e.target.files?.[0]) handleFileUpload("logoPath", e.target.files[0]);
                      }}
                      disabled={uploadingField === "logoPath"}
                    />
                    {uploadingField === "logoPath" && (
                      <div className="absolute inset-0 bg-white/80 flex items-center justify-center rounded-lg">
                        <Loader2 className="h-5 w-5 animate-spin text-primary" />
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <Label className="text-xs text-gray-600 mb-1.5 block">{isRTL ? "أيقونة المتصفح" : "Favicon"}</Label>
                  <div className="border-2 border-dashed border-gray-200 rounded-lg p-4 text-center hover:bg-gray-50 transition-colors relative group">
                    {previewUrls.faviconUrl ? (
                      <div className="flex flex-col items-center">
                        <img src={previewUrls.faviconUrl} alt="Favicon" className="h-8 w-8 object-contain mb-2" />
                        <span className="text-[10px] text-gray-500">{isRTL ? "انقر للتغيير" : "Click to change"}</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center py-2">
                        <Globe className="h-6 w-6 text-gray-300 mb-1" />
                        <span className="text-xs text-gray-500">{isRTL ? "رفع الأيقونة" : "Upload Favicon"}</span>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/x-icon, image/png, image/vnd.microsoft.icon"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      onChange={(e) => {
                        if (e.target.files?.[0]) handleFileUpload("faviconPath", e.target.files[0]);
                      }}
                      disabled={uploadingField === "faviconPath"}
                    />
                    {uploadingField === "faviconPath" && (
                      <div className="absolute inset-0 bg-white/80 flex items-center justify-center rounded-lg">
                        <Loader2 className="h-5 w-5 animate-spin text-primary" />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t space-y-5">
                <div>
                  <Label className="text-xs text-gray-600 mb-1.5 block">{isRTL ? "لون العلامة التجارية" : "Brand Color"}</Label>
                  <p className="text-[11px] text-gray-500 mb-2">
                    {isRTL ? "سننشئ تلقائياً ألوان الأزرار والبطاقات والنصوص المتناسقة." : "Buttons, cards, borders and readable text colors are generated automatically."}
                  </p>
                  <div className="flex gap-2 max-w-sm">
                    <Input
                      type="color"
                      value={settings.brandColor || settings.primaryColor || "#2563eb"}
                      onChange={(e) => handleSettingsChange("brandColor", e.target.value)}
                      className="w-14 p-1 h-10 cursor-pointer"
                    />
                    <Input
                      value={settings.brandColor || settings.primaryColor || "#2563eb"}
                      onChange={(e) => handleSettingsChange("brandColor", e.target.value)}
                      className="flex-1 uppercase font-mono text-xs"
                    />
                  </div>
                </div>

                <div>
                  <Label className="text-xs text-gray-600 mb-2 block">{isRTL ? "نمط البوابة" : "Portal Style"}</Label>
                  <div className="grid grid-cols-3 gap-2">
                    {(["clean", "modern", "premium"] as const).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleSettingsChange("themePreset", preset)}
                        className={`rounded-xl border p-3 text-start transition-all ${
                          (settings.themePreset || "clean") === preset
                            ? "border-primary ring-2 ring-primary/15 bg-primary/5"
                            : "border-gray-200 hover:border-gray-300"
                        }`}
                      >
                        <span className={`block h-9 rounded-md mb-2 border ${
                          preset === "clean" ? "bg-white" : preset === "modern" ? "bg-blue-50 rounded-xl" : "bg-slate-900"
                        }`} />
                        <span className="text-xs font-semibold capitalize">
                          {isRTL ? ({ clean: "بسيط", modern: "عصري", premium: "فاخر" }[preset]) : preset}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <Label className="text-xs text-gray-600 mb-2 block">{isRTL ? "شكل رأس الصفحة" : "Header Appearance"}</Label>
                  <div className="grid grid-cols-3 gap-2">
                    {(["light", "brand", "dark"] as const).map((style) => (
                      <button
                        key={style}
                        type="button"
                        onClick={() => handleSettingsChange("headerStyle", style)}
                        className={`rounded-lg border px-3 py-2.5 text-xs font-semibold capitalize transition-all ${
                          (settings.headerStyle || "light") === style
                            ? "border-primary ring-2 ring-primary/15"
                            : "border-gray-200"
                        }`}
                      >
                        <span
                          className="block h-3 rounded mb-2"
                          style={{ backgroundColor: style === "light" ? "#ffffff" : style === "dark" ? "#0f172a" : (settings.brandColor || settings.primaryColor || "#2563eb") }}
                        />
                        {isRTL ? ({ light: "فاتح", brand: "بلون العلامة", dark: "داكن" }[style]) : style}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t">
                <Label className="text-xs text-gray-600 mb-2 block">{isRTL ? "الخطوط (Google Fonts)" : "Typography (Google Fonts)"}</Label>
                <div className="grid grid-cols-2 gap-4">
                  <Input 
                    placeholder={isRTL ? "خط العناوين (مثال: Cairo)" : "Heading Font (e.g. Inter)"}
                    value={settings.fontHeading || ""}
                    onChange={(e) => handleSettingsChange("fontHeading", e.target.value)}
                    className="text-sm"
                  />
                  <Input 
                    placeholder={isRTL ? "خط النصوص (مثال: Tajawal)" : "Body Font (e.g. Roboto)"}
                    value={settings.fontBody || ""}
                    onChange={(e) => handleSettingsChange("fontBody", e.target.value)}
                    className="text-sm"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-gray-200 shadow-sm">
            <CardHeader className="border-b bg-gray-50/50 pb-4">
              <CardTitle className="text-base flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                {isRTL ? "المحتوى الترحيبي والاتصال" : "Welcome Content & Contacts"}
              </CardTitle>
              <CardDescription>
                {isRTL ? "ما يراه المريض عند الدخول إلى بوابتك" : "What patients see when accessing your portal"}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6 space-y-5">
              <div className="rounded-lg border p-4 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <Label htmlFor="hospital-contact-visible" className="font-semibold">{isRTL ? "إظهار صفحة تواصل معنا" : "Show Contact Us page"}</Label>
                    <p className="text-xs text-gray-500 mt-1">{isRTL ? "تظهر في قائمة البوابة وأسفل الصفحات. تعرض بيانات مستشفاك فقط." : "Appears in portal navigation and footer. Shows only your hospital's contact details."}</p>
                  </div>
                  <Switch id="hospital-contact-visible" checked={settings.showContactPage === true}
                    onCheckedChange={(checked) => handleSettingsChange("showContactPage", checked)}
                    data-testid="switch-hospital-contact" />
                </div>
                <div>
                  <Label htmlFor="hospital-hotline" className="text-xs text-gray-600 mb-1.5 block">{isRTL ? "الخط الساخن للمستشفى" : "Hospital Hotline"}</Label>
                  <Input id="hospital-hotline" type="tel" dir="ltr" value={settings.hotline || ""}
                    onChange={(e) => handleSettingsChange("hotline", e.target.value || null)}
                    placeholder="15992 / +20 2 1234 5678" data-testid="input-hospital-hotline" />
                  <p className="text-xs text-gray-500 mt-1">{isRTL ? "قابل للضغط للاتصال في رأس البوابة، حتى عند إخفاء صفحة الاتصال. اتركه فارغاً لإخفائه." : "Tap to call from the portal header, even when Contact Us is hidden. Leave blank to hide."}</p>
                </div>
                <p className="text-xs text-gray-500">{isRTL ? "اضغط «حفظ التغييرات» لتطبيق إعدادات البوابة." : "Select Save Changes to apply portal settings."}</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <h3 className="font-semibold text-sm border-b pb-2">{isRTL ? "المحتوى بالإنجليزية" : "English Content"}</h3>
                  <div>
                    <Label className="text-xs text-gray-600 mb-1.5 block">Welcome Text</Label>
                    <textarea 
                      value={settings.welcomeEn || ""}
                      onChange={(e) => handleSettingsChange("welcomeEn", e.target.value)}
                      placeholder="Welcome to our center! Book your appointments easily online..."
                      className="w-full rounded-md border border-gray-200 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-none h-24"
                    />
                  </div>
                </div>
                
                <div className="space-y-4" dir="rtl">
                  <h3 className="font-semibold text-sm border-b pb-2">المحتوى بالعربية</h3>
                  <div>
                    <Label className="text-xs text-gray-600 mb-1.5 block">نص الترحيب</Label>
                    <textarea 
                      value={settings.welcomeAr || ""}
                      onChange={(e) => handleSettingsChange("welcomeAr", e.target.value)}
                      placeholder="مرحباً بكم! احجز مواعيدك بسهولة عبر الإنترنت..."
                      className="w-full rounded-md border border-gray-200 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-none h-24"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <Label className="text-xs text-gray-600 mb-1.5 block">{isRTL ? "البريد الإلكتروني للاتصال" : "Contact Email"}</Label>
                  <Input 
                    value={settings.contact?.email || ""}
                    onChange={(e) => handleContactChange("email", e.target.value)}
                    placeholder="info@myhospital.com"
                    type="email"
                  />
                </div>
                <div>
                  <Label className="text-xs text-gray-600 mb-1.5 block">{isRTL ? "رقم هاتف الاتصال" : "Contact Phone"}</Label>
                  <Input 
                    value={settings.contact?.phone || ""}
                    onChange={(e) => handleContactChange("phone", e.target.value)}
                    placeholder="+20 123 456 7890"
                    dir="ltr"
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Live Preview Pane */}
        <div className="hidden lg:block lg:col-span-1 sticky top-6 self-start">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-gray-900">{isRTL ? "معاينة مباشرة" : "Live Preview"}</h3>
            <p className="text-xs text-gray-500">{isRTL ? "هكذا ستبدو البوابة للمرضى" : "How your portal will look to patients"}</p>
          </div>
          <BrandingPreview formData={formData} previewUrls={previewUrls} isRTL={isRTL} />
        </div>
      </div>
    </div>
  );
}
