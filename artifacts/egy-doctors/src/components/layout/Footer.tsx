import { useLanguage } from "@/context/LanguageContext";
import { useTenant, TenantLink as Link } from "@/context/TenantContext";
import { ShieldCheck } from "lucide-react";

export function Footer() {
  const { lang, t } = useLanguage();
  const { isTenant, branding, portal } = useTenant() || {};

  return (
    <footer className={`border-t py-16 mt-auto ${isTenant ? 'tenant-footer' : 'bg-[#0F172A] border-[#1E293B]'}`}>
      <div className="max-w-5xl mx-auto px-4 flex flex-col md:flex-row justify-between items-center gap-4">
        <div className="text-center md:text-start">
          {isTenant && branding?.logoUrl ? (
            <img src={branding.logoUrl} alt="Logo" className="h-6 object-contain opacity-80" />
          ) : isTenant && branding?.name ? (
            <p className="text-lg font-bold text-primary-foreground font-brand tracking-tight">
              {lang === "ar" ? (branding.nameAr || branding.name) : branding.name}
            </p>
          ) : lang === "ar" ? (
            <p className="text-lg font-bold text-white font-brand tracking-tight">إيجي <span className="text-[#D4A853]">دكتورز</span></p>
          ) : (
            <p className="text-lg font-bold text-white font-brand tracking-tight">
              EG<span className="text-[#D4A853]">Y Doctors</span>
            </p>
          )}
          <p className={`text-xs mt-1 ${isTenant ? 'text-primary-foreground/60' : 'text-gray-500'}`}>
            &copy; {new Date().getFullYear()}{" "}
            {isTenant ? (
              branding?.name || (lang === "ar" ? "إيجي دكتورز" : "EGY Doctors")
            ) : (
              lang === "ar" ? "إيجي دكتورز" : "EGY Doctors"
            )}. {t.footer.rights}
          </p>
        </div>
        <div className={`flex gap-6 text-sm ${isTenant ? 'text-primary-foreground/70' : 'text-gray-400'}`}>
          <Link href="/privacy" className={`transition-colors ${isTenant ? 'hover:text-accent' : 'hover:text-[#D4A853]'}`} data-testid="link-footer-privacy">
            {t.footer.privacy}
          </Link>
          <Link href="/terms" className={`transition-colors ${isTenant ? 'hover:text-accent' : 'hover:text-[#D4A853]'}`} data-testid="link-footer-terms">
            {t.footer.terms}
          </Link>
          {(!isTenant || portal?.showContactPage) && <Link href="/contact" className={`transition-colors ${isTenant ? 'hover:text-accent' : 'hover:text-[#D4A853]'}`} data-testid="link-footer-contact">
            {t.footer.contact}
          </Link>}
          {!isTenant && <Link href="/admin" className="transition-colors flex items-center gap-1 hover:text-[#D4A853]" data-testid="link-footer-admin">
            <ShieldCheck className="w-3.5 h-3.5" />
            {lang === "ar" ? "الإدارة" : "Admin"}
          </Link>}
        </div>
      </div>
      {isTenant && <p className="mt-6 text-center text-xs opacity-70 px-4" dir="ltr" data-testid="hospital-powered-by">
        Powered by Dawaa Digital Solutions
      </p>}
    </footer>
  );
}
