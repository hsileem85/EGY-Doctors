import { useState } from "react";
import { Newspaper, Info, LogOut, UserCog, LayoutDashboard, CalendarDays, Home, PhoneCall, Menu, X, Wallet } from "lucide-react";
import { TenantLink as Link, useTenantLocation as useLocation } from "@/context/TenantContext";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/context/LanguageContext";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { NotificationBell } from "./NotificationBell";
import { telephoneHref } from "@/lib/hospitalPortal";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function Navbar() {
  const { lang, setLang, t } = useLanguage();
  const { user, signOut } = useAuth();
  const { isTenant, branding, portal } = useTenant() || {};
  const hotlineHref = telephoneHref(isTenant ? portal?.hotline : "15992");
  const [, setLocation] = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  usePushNotifications();

  const initials = user?.name
    ? user.name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase()
    : "?";

  const marketplaceLinks = [
    { href: "/", icon: Home, labelEn: "Home", labelAr: "الرئيسية" },
    { href: "/vet", icon: null, labelEn: "EGY Vet", labelAr: "إيجي بيطري" },
    { href: "/magazine", icon: Newspaper, labelEn: "Magazine", labelAr: "المجلة" },
    { href: "/about", icon: Info, labelEn: "About", labelAr: "من نحن" },
    { href: "/contact", icon: PhoneCall, labelEn: "Contact Us", labelAr: "تواصل معنا" },
  ];
  const navLinks = isTenant ? [
    { href: "/", icon: Home, labelEn: "Home", labelAr: "الرئيسية" },
    { href: "/search", icon: CalendarDays, labelEn: "Book an Appointment", labelAr: "احجز موعداً" },
    ...(portal?.showContactPage ? [
      { href: "/contact", icon: PhoneCall, labelEn: "Contact Us", labelAr: "تواصل معنا" },
    ] : []),
  ] : marketplaceLinks;

  return (
    <nav className={`border-b z-50 w-full ${isTenant ? 'tenant-header' : 'bg-[#0F172A] border-[#1E293B]'}`}>
      {/* ── Main row ── */}
      <div className="max-w-5xl mx-auto flex h-14 sm:h-16 items-center justify-between px-4">
        {/* Logo + hotline */}
        <div className={isTenant ? "flex min-w-0 items-center gap-2 sm:gap-3" : "flex shrink-0 items-center gap-3"}>
          <Link href="/" className={`flex items-center gap-1.5 whitespace-nowrap ${isTenant ? "min-w-0" : "shrink-0"}`} data-testid="link-home">
            {isTenant && branding?.logoUrl ? (
              <img src={branding.logoUrl} alt="Logo" className="h-8 min-w-0 max-w-[100px] sm:max-w-[120px] object-contain" />
            ) : isTenant && branding?.name ? (
              <span className="text-lg sm:text-xl font-bold tracking-tight font-brand truncate max-w-[100px] sm:max-w-[150px]">
                {lang === "ar" ? (branding.nameAr || branding.name) : branding.name}
              </span>
            ) : lang === "ar" ? (
              <span className="text-lg sm:text-xl font-bold text-white tracking-tight font-brand">
                إيجي <span className="text-[#D4A853]">دكتورز</span>
              </span>
            ) : (
              <span className="flex shrink-0 items-center gap-0 whitespace-nowrap text-lg sm:text-xl font-bold tracking-tight font-brand">
                <span className="text-white">EG</span>
                <span className="text-[#D4A853]">Y Doctors</span>
              </span>
            )}
          </Link>
          {isTenant ? (hotlineHref && (
            <a href={hotlineHref} className="flex shrink-0 items-center gap-1 rounded-full px-2 py-1 bg-primary-foreground/10 max-w-[85px] sm:max-w-[130px]"
              aria-label={`${lang === "ar" ? "اتصل بالخط الساخن" : "Call hotline"} ${portal?.hotline}`} data-testid="link-hospital-hotline">
              <PhoneCall className="w-3 h-3 shrink-0" />
              <span dir="ltr" className="text-xs font-bold truncate">{portal?.hotline}</span>
            </a>
          )) : (
          <a
            href={hotlineHref}
            className="flex shrink-0 items-center gap-1 rounded-full px-2 py-1 sm:px-2.5 bg-[#1E293B]"
            aria-label={`${lang === "ar" ? "اتصل بالخط الساخن" : "Call hotline"} 15992`}
            title={`${lang === "ar" ? "اتصل بالخط الساخن" : "Call hotline"} 15992`}
            data-testid="link-marketplace-hotline"
          >
            <PhoneCall className="w-3 h-3 text-[#D4A853]" />
            <span className="text-xs font-bold tracking-wide text-white">15992</span>
          </a>
          )}
        </div>

        {/* Right side */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-4">
          {/* Desktop nav links */}
          <div className="hidden md:flex items-center gap-1">
            {navLinks.map(({ href, icon: Icon, labelEn, labelAr }) => (
              <Link key={href} href={href}>
                <Button
                  variant="ghost"
                  className={`text-sm font-normal h-8 px-3 hover:bg-transparent ${isTenant ? 'opacity-70 hover:opacity-100 hover:text-primary' : 'text-gray-400 hover:text-[#D4A853]'}`}
                >
                  {Icon && <Icon className="h-4 w-4 mr-1" />}
                  {href === "/vet" ? (
                    lang === "ar" ? (
                      <><span className={isTenant ? "text-primary-foreground" : "text-white"}>إيجي</span><span className="text-emerald-400"> بيطري 🐾</span></>
                    ) : (
                      <span className="inline-flex gap-0"><span className={isTenant ? "text-primary-foreground" : "text-white"}>EG</span><span className="text-emerald-400">Y Vet 🐾</span></span>
                    )
                  ) : (lang === "ar" ? labelAr : labelEn)}
                </Button>
              </Link>
            ))}
          </div>

          <div className={`w-px h-6 hidden md:block ${isTenant ? 'bg-primary-foreground/20' : 'bg-[#334155]'}`} />

          {/* Notification bell — logged-in users only */}
          <NotificationBell />

          {/* Language toggle */}
          <button
            onClick={() => setLang(lang === "en" ? "ar" : "en")}
            data-testid="button-toggle-language"
            className={`text-sm transition-colors px-2 py-1 shrink-0 ${isTenant ? 'text-primary-foreground/70 hover:text-primary-foreground' : 'text-gray-300 hover:text-white'}`}
          >
            {lang === "en" ? "ع" : "EN"}
          </button>

          {/* Auth: logged-in dropdown or guest buttons */}
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 focus:outline-none group">
                  <div className={`w-8 h-8 rounded-full overflow-hidden ring-2 transition-all select-none flex-shrink-0 ${isTenant ? 'ring-accent/30 group-hover:ring-accent/60' : 'ring-[#D4A853]/30 group-hover:ring-[#D4A853]/60'}`}>
                    {user.image ? (
                      <img src={user.image} alt={user.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className={`w-full h-full flex items-center justify-center text-sm font-bold ${isTenant ? 'bg-accent text-accent-foreground' : 'bg-[#D4A853] text-[#0F172A]'}`}>
                        {initials}
                      </div>
                    )}
                  </div>
                  <span className={`hidden sm:block text-sm transition-colors max-w-[120px] truncate ${isTenant ? 'text-primary-foreground/80 group-hover:text-primary-foreground' : 'text-gray-300 group-hover:text-white'}`}>
                    {user.name}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className={`w-52 ${isTenant ? 'bg-primary border-primary-foreground/10 text-primary-foreground' : 'bg-[#1E293B] border-[#334155] text-white'}`}>
                <div className={`px-3 py-3 border-b flex items-center gap-3 ${isTenant ? 'border-primary-foreground/10' : 'border-[#334155]'}`}>
                  <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0">
                    {user.image ? (
                      <img src={user.image} alt={user.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className={`w-full h-full flex items-center justify-center text-sm font-bold ${isTenant ? 'bg-accent text-accent-foreground' : 'bg-[#D4A853] text-[#0F172A]'}`}>
                        {initials}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className={`text-sm font-semibold truncate ${isTenant ? 'text-primary-foreground' : 'text-white'}`}>{user.name}</p>
                    <p className={`text-xs capitalize ${isTenant ? 'text-primary-foreground/60' : 'text-gray-400'}`}>{user.role === "medical_center" ? "Medical Center" : user.role === "patient" ? "User" : user.role}</p>
                  </div>
                </div>
                {user.role === "patient" && (
                  <DropdownMenuItem
                    className={`gap-2 cursor-pointer mt-1 ${isTenant ? 'hover:bg-accent/10 focus:bg-accent/10 focus:text-accent' : 'hover:bg-[#D4A853]/10 focus:bg-[#D4A853]/10 focus:text-[#D4A853]'}`}
                    onClick={() => setLocation("/patient/dashboard?view=wallet")}
                  >
                    <Wallet className={`h-4 w-4 ${isTenant ? 'text-accent' : 'text-[#D4A853]'}`} />
                    {lang === "ar" ? "محفظتي" : "My Wallet"}
                  </DropdownMenuItem>
                )}
                {user.role === "patient" && (
                  <DropdownMenuItem
                    className={`gap-2 cursor-pointer ${isTenant ? 'hover:bg-accent/10 focus:bg-accent/10 focus:text-accent' : 'hover:bg-[#D4A853]/10 focus:bg-[#D4A853]/10 focus:text-[#D4A853]'}`}
                    onClick={() => setLocation("/patient/dashboard?view=appointments")}
                  >
                    <CalendarDays className={`h-4 w-4 ${isTenant ? 'text-accent' : 'text-[#D4A853]'}`} />
                    {lang === "ar" ? "مواعيدي" : "My Appointments"}
                  </DropdownMenuItem>
                )}
                {user.role === "doctor" && (
                  <DropdownMenuItem
                    className={`gap-2 cursor-pointer mt-1 ${isTenant ? 'hover:bg-accent/10 focus:bg-accent/10 focus:text-accent' : 'hover:bg-[#D4A853]/10 focus:bg-[#D4A853]/10 focus:text-[#D4A853]'}`}
                    onClick={() => setLocation("/dashboard")}
                  >
                    <LayoutDashboard className={`h-4 w-4 ${isTenant ? 'text-accent' : 'text-[#D4A853]'}`} />
                    {lang === "ar" ? "لوحة التحكم" : "Dashboard"}
                  </DropdownMenuItem>
                )}
                {user.role === "medical_center" && (
                  <DropdownMenuItem
                    className={`gap-2 cursor-pointer mt-1 ${isTenant ? 'hover:bg-accent/10 focus:bg-accent/10 focus:text-accent' : 'hover:bg-[#D4A853]/10 focus:bg-[#D4A853]/10 focus:text-[#D4A853]'}`}
                    onClick={() => setLocation("/medical-center/dashboard")}
                  >
                    <LayoutDashboard className={`h-4 w-4 ${isTenant ? 'text-accent' : 'text-[#D4A853]'}`} />
                    {lang === "ar" ? "لوحة التحكم" : "Dashboard"}
                  </DropdownMenuItem>
                )}
                {user.role === "medical_center" && (
                  <DropdownMenuItem
                    className={`gap-2 cursor-pointer ${isTenant ? 'hover:bg-accent/10 focus:bg-accent/10 focus:text-accent' : 'hover:bg-[#D4A853]/10 focus:bg-[#D4A853]/10 focus:text-[#D4A853]'}`}
                    onClick={() => setLocation("/medical-center/profile-setup")}
                  >
                    <UserCog className={`h-4 w-4 ${isTenant ? 'text-accent' : 'text-[#D4A853]'}`} />
                    {lang === "ar" ? "تعديل الملف الشخصي" : "Edit Profile"}
                  </DropdownMenuItem>
                )}
                {user.role === "doctor" && (
                  <DropdownMenuItem
                    className={`gap-2 cursor-pointer ${isTenant ? 'hover:bg-accent/10 focus:bg-accent/10 focus:text-accent' : 'hover:bg-[#D4A853]/10 focus:bg-[#D4A853]/10 focus:text-[#D4A853]'}`}
                    onClick={() => setLocation("/edit-profile")}
                  >
                    <UserCog className={`h-4 w-4 ${isTenant ? 'text-accent' : 'text-[#D4A853]'}`} />
                    {lang === "ar" ? "تعديل الملف الشخصي" : "Edit Profile"}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator className={isTenant ? "bg-primary-foreground/20" : "bg-[#334155]"} />
                <DropdownMenuItem
                  className="gap-2 cursor-pointer text-red-400 hover:bg-red-500/10 focus:bg-red-500/10 focus:text-red-400"
                  onClick={() => { signOut(); setLocation("/"); }}
                >
                  <LogOut className="h-4 w-4" />
                  {lang === "ar" ? "تسجيل الخروج" : "Sign Out"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              <Link href="/auth" data-testid="link-sign-in" className="hidden sm:block">
                <Button
                  variant="ghost"
                  className={`text-sm font-normal h-8 px-3 hover:bg-transparent ${isTenant ? 'text-primary-foreground/80 hover:text-primary-foreground' : 'text-gray-300 hover:text-white'}`}
                >
                  {lang === "ar" ? "تسجيل الدخول" : "Sign In"}
                </Button>
              </Link>
              <Link href="/auth?tab=signup" data-testid="link-sign-up">
                <Button className={`text-sm font-normal h-8 px-3 border-none ${isTenant ? 'bg-accent text-accent-foreground hover:opacity-90' : 'bg-[#D4A853] text-[#0F172A] hover:bg-[#C49A48]'}`}>
                  {lang === "ar" ? "إنشاء حساب" : "Sign Up"}
                </Button>
              </Link>
            </>
          )}

          {/* Hamburger — mobile only */}
          <button
            onClick={() => setMobileOpen((o) => !o)}
            className={`md:hidden p-1.5 rounded-lg transition-colors ${isTenant ? 'text-primary-foreground/70 hover:text-primary-foreground hover:bg-primary-foreground/10' : 'text-gray-400 hover:text-white hover:bg-[#1E293B]'}`}
            aria-label="Toggle menu"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* ── Mobile drawer ── */}
      {mobileOpen && (
        <div className={`md:hidden border-t px-4 py-3 space-y-0.5 ${isTenant ? 'border-primary-foreground/10 bg-primary/95' : 'border-[#1E293B] bg-[#0A1120]'}`}>
          {navLinks.map(({ href, icon: Icon, labelEn, labelAr }) => (
            <Link key={href} href={href}>
              <button
                onClick={() => setMobileOpen(false)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors text-left ${isTenant ? 'text-primary-foreground/80 hover:text-accent hover:bg-primary-foreground/10' : 'text-gray-300 hover:text-[#D4A853] hover:bg-[#1E293B]'}`}
              >
                {Icon && <Icon className="h-4 w-4 shrink-0" />}
                {href === "/vet" ? (
                  lang === "ar" ? (
                    <><span className={isTenant ? "text-primary-foreground" : "text-white"}>إيجي</span><span className="text-emerald-400"> بيطري 🐾</span></>
                  ) : (
                    <span className="inline-flex gap-0"><span className={isTenant ? "text-primary-foreground" : "text-white"}>EG</span><span className="text-emerald-400">Y Vet 🐾</span></span>
                  )
                ) : (lang === "ar" ? labelAr : labelEn)}
              </button>
            </Link>
          ))}

          {!user && (
            <Link href="/auth">
              <button
                onClick={() => setMobileOpen(false)}
                className={`w-full flex items-center justify-center gap-2 mt-2 px-4 py-2.5 rounded-lg text-sm font-semibold border transition-colors ${isTenant ? 'text-accent border-accent/30 hover:bg-accent/10' : 'text-[#D4A853] border-[#D4A853]/30 hover:bg-[#D4A853]/10'}`}
              >
                {lang === "ar" ? "تسجيل الدخول" : "Sign In"}
              </button>
            </Link>
          )}

          {user && (
            <button
              onClick={() => { signOut(); setLocation("/"); setMobileOpen(false); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-red-400 hover:bg-red-500/10 transition-colors mt-2"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {lang === "ar" ? "تسجيل الخروج" : "Sign Out"}
            </button>
          )}
        </div>
      )}
    </nav>
  );
}
