import React from "react";
import { Globe, User, Phone, MapPin } from "lucide-react";
import type { BrandingData } from "@/lib/api";
import { resolveTenantTheme } from "@/lib/tenantTheme";
import { telephoneHref } from "@/lib/hospitalPortal";

export function BrandingPreview({ formData, previewUrls, isRTL }: { formData: Partial<BrandingData>, previewUrls?: { logoUrl?: string; faviconUrl?: string }, isRTL: boolean }) {
  const settings = formData.tenantSettings || {};
  const theme = resolveTenantTheme(settings);
  const headingFont = settings.fontHeading || "Plus Jakarta Sans";
  const bodyFont = settings.fontBody || "Inter";

  const titleEn = "Welcome to Our Hospital";
  const titleAr = "مرحباً بكم في مستشفانا";
  const textEn = settings.welcomeEn || "Book your appointments easily online.";
  const textAr = settings.welcomeAr || "احجز مواعيدك بسهولة عبر الإنترنت.";

  return (
    <div className="border border-gray-200 rounded-xl overflow-hidden shadow-sm flex flex-col bg-white h-full max-h-[500px]">
      {/* Mock Browser Header */}
      <div className="bg-gray-100 border-b border-gray-200 px-4 py-2 flex items-center gap-2">
        <div className="flex gap-1.5">
          <div className="w-3 h-3 rounded-full bg-red-400" />
          <div className="w-3 h-3 rounded-full bg-amber-400" />
          <div className="w-3 h-3 rounded-full bg-green-400" />
        </div>
        <div className="mx-auto bg-white border border-gray-200 rounded-md text-[10px] text-gray-500 px-3 py-1 flex items-center gap-1.5 w-2/3 max-w-[200px]">
          <Globe className="w-3 h-3" />
          <span className="truncate">
            {formData.customDomain || `egydoctors.com/t/${formData.slug || "hospital"}`}
          </span>
        </div>
      </div>

      {/* Mock Page Content */}
      <div 
        className="flex-1 overflow-y-auto"
        style={{ fontFamily: `"${bodyFont}", sans-serif`, backgroundColor: theme.page, color: theme.foreground }}
        dir={isRTL ? "rtl" : "ltr"}
      >
        {/* Mock Navbar */}
        <div className="px-4 py-3 border-b flex items-center justify-between" style={{ backgroundColor: theme.header, color: theme.headerForeground, borderColor: theme.border }}>
          <div className="flex items-center gap-2">
            {previewUrls?.logoUrl ? (
              <img src={previewUrls.logoUrl} className="h-6 object-contain" alt="Logo" />
            ) : (
              <span className="font-bold text-sm" style={{ fontFamily: `"${headingFont}", sans-serif` }}>
                {isRTL ? titleAr : titleEn}
              </span>
            )}
          </div>
          <div className="flex gap-2 items-center text-[10px]">
            {telephoneHref(settings.hotline) && <span className="flex items-center gap-1" dir="ltr"><Phone className="h-3 w-3" />{settings.hotline}</span>}
            {settings.showContactPage && <span>{isRTL ? "تواصل معنا" : "Contact Us"}</span>}
          </div>
        </div>

        {/* Mock Hero */}
        <div className="px-4 py-8 text-center" style={{ backgroundColor: theme.hero, color: theme.heroForeground }}>
          <h2 className="font-bold mb-2 text-xl" style={{ fontFamily: `"${headingFont}", sans-serif` }}>
            {isRTL ? titleAr : titleEn}
          </h2>
          <p className="text-xs max-w-xs mx-auto mb-4 opacity-70">
            {isRTL ? textAr : textEn}
          </p>
          <div className="inline-flex text-xs px-4 py-1.5 rounded-full font-medium" style={{ backgroundColor: theme.brand, color: theme.brandForeground }}>
            {isRTL ? "احجز الآن" : "Book Now"}
          </div>
        </div>

        {/* Mock Content */}
        <div className="p-4 space-y-4">
          <div className="h-4 w-1/3 bg-gray-100 rounded" />
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 border" style={{ backgroundColor: theme.surface, borderColor: theme.border, borderRadius: theme.radius, boxShadow: theme.shadow }}>
              <div className="w-6 h-6 rounded-full mb-2 flex items-center justify-center" style={{ backgroundColor: theme.surfaceMuted, color: theme.brand }}>
                <User className="w-3 h-3" />
              </div>
              <div className="h-2.5 w-1/2 bg-gray-200 rounded mb-1" />
              <div className="h-2 w-3/4 bg-gray-100 rounded" />
            </div>
            <div className="p-3 border" style={{ backgroundColor: theme.surface, borderColor: theme.border, borderRadius: theme.radius, boxShadow: theme.shadow }}>
              <div className="w-6 h-6 rounded-full mb-2 flex items-center justify-center" style={{ backgroundColor: theme.surfaceMuted, color: theme.brand }}>
                <User className="w-3 h-3" />
              </div>
              <div className="h-2.5 w-1/2 bg-gray-200 rounded mb-1" />
              <div className="h-2 w-3/4 bg-gray-100 rounded" />
            </div>
          </div>
        </div>

        {/* Mock Footer */}
        <div className="p-4 bg-gray-50 border-t border-gray-100 mt-auto">
          <div className="flex items-center gap-1 text-[10px] text-gray-500 mb-1">
            <Phone className="w-3 h-3" />
            {settings.contact?.phone || "+20 123 456 7890"}
          </div>
          <div className="flex items-center gap-1 text-[10px] text-gray-500">
            <MapPin className="w-3 h-3" />
            {settings.contact?.email || "info@hospital.com"}
          </div>
          <div className="mt-3 text-center text-[9px] text-gray-400">
            Powered by Dawaa Digital Solutions
          </div>
        </div>
      </div>
    </div>
  );
}
