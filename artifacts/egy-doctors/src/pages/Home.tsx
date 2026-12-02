import { useState, useMemo, useEffect, useCallback } from "react";
import { TenantLink as Link, useTenantLocation as useLocation } from "@/context/TenantContext";
import {
  Search,
  MapPin,
  HeartPulse,
  Star,
  Navigation,
  LocateFixed,
  Phone,
  ChevronRight,
  Brain,
  Heart,
  Eye,
  Smile,
  Activity,
  Sparkles,
  Baby,
  Microscope,
  Stethoscope,
  Wind,
  FlaskConical,
  Pill,
  Flower2,
  Droplets,
  Scan,
  Bone,
  Building2,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Layout } from "@/components/layout/Layout";
import { useLanguage } from "@/context/LanguageContext";
import { useQuery } from "@tanstack/react-query";
import { useTenant } from "@/context/TenantContext";
import { getDoctors, getSpecialties, getStats, getCities, getAreas, getMedicalCentersDirectory, getServices, type ApiDoctor, type ApiCity, type ApiArea, type MedicalCenterDirectoryEntry, type ApiService } from "@/lib/api";

type SortOption = "nearest" | "rating" | "fee";
type ApiDoctorWithDist = ApiDoctor & { distanceKm?: number | null };

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const STATIC_STATS = [
  { key: "clinics", label: "Verified Clinics",  labelAr: "عيادة موثقة" },
  { key: "govs",    label: "Governorates",      labelAr: "محافظة" },
  { key: "books",   value: "150K+", label: "Monthly Bookings", labelAr: "حجز شهرياً" },
  { key: "rating",  value: "4.9★",  label: "Avg. Rating",      labelAr: "متوسط التقييم" },
] as const;

export default function Home() {
  const [_, setLocation] = useLocation();
  const [doctorName, setDoctorName] = useState("");
  const [specialty, setSpecialty] = useState<string>("");
  const [selectedCityId, setSelectedCityId] = useState<number | null>(null);
  const [selectedAreaId, setSelectedAreaId] = useState<number | null>(null);
  const [selectedMedicalCenterId, setSelectedMedicalCenterId] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<SortOption>("rating");
  const [isDetecting, setIsDetecting] = useState(false);
  const [locationName, setLocationName] = useState("");
  const [shownPhones, setShownPhones] = useState<Map<number, Set<number>>>(new Map());
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [nearMeActive, setNearMeActive] = useState(false);
  const [locationToast, setLocationToast] = useState<string | null>(null);
  const [centerServiceFilters, setCenterServiceFilters] = useState<Set<number>>(new Set());
  const { t, dir } = useLanguage();
  const isRTL = dir === "rtl";
  const { isTenant, branding, content, centerId, slug } = useTenant() || {};

  const { data: stats } = useQuery({ queryKey: ["stats"], queryFn: getStats, staleTime: 5 * 60 * 1000 });
  const { data: medicalCenters = [] } = useQuery<MedicalCenterDirectoryEntry[]>({
    queryKey: ["medicalCentersDirectory"],
    queryFn: () => getMedicalCentersDirectory(),
    staleTime: 5 * 60 * 1000,
  });
  const { data: serviceOptions = [] } = useQuery<ApiService[]>({
    queryKey: ["services", "medical"],
    queryFn: () => getServices({ isVeterinary: false }),
    staleTime: 5 * 60 * 1000,
  });
  const clinicsValue = stats ? stats.clinicsCount.toLocaleString() : "—";
  const citiesValue = stats ? stats.citiesWithClinics.toLocaleString() : "—";

  const filteredMedicalCenters = useMemo(() => {
    const nonVet = medicalCenters.filter((c) => c.subType !== "VETERINARY_CLINIC");
    if (centerServiceFilters.size === 0) return nonVet;
    return nonVet.filter((c) => c.services?.some((s) => centerServiceFilters.has(s.id)));
  }, [medicalCenters, centerServiceFilters]);

  const medicalCenterOptions = useMemo(() => {
    if (isTenant) {
      if (!centerId) return [];
      const label = isRTL
        ? branding?.nameAr || branding?.name || slug || "المركز الطبي"
        : branding?.name || branding?.nameAr || slug || "Medical Center";
      return [{ value: centerId, label }];
    }
    return medicalCenters.filter((center) => center.subType !== "VETERINARY_CLINIC").map((center) => ({
      value: center.id,
      label: isRTL ? center.nameAr || center.name : center.name,
    }));
  }, [isTenant, centerId, branding?.name, branding?.nameAr, slug, isRTL, medicalCenters]);

  function toggleCenterServiceFilter(value: number) {
    setCenterServiceFilters((prev) => {
      const next = new Set(prev);
      next.has(value) ? next.delete(value) : next.add(value);
      return next;
    });
  }

  function showToast(msg: string) {
    setLocationToast(msg);
    setTimeout(() => setLocationToast(null), 4000);
  }

  function togglePhone(docId: number, clinicIdx: number) {
    setShownPhones(prev => {
      const next = new Map(prev);
      const set = new Set(next.get(docId) ?? []);
      set.has(clinicIdx) ? set.delete(clinicIdx) : set.add(clinicIdx);
      next.set(docId, set);
      return next;
    });
  }

  function getPricingInfo(doc: ApiDoctor): { price: string; prefix: string; suffix: string; multiple: boolean } {
    const fees = doc.clinics.map(c => c.fee).filter((f): f is number => f != null && f > 0);
    if (fees.length === 0) {
      const fallback = doc.fee ?? 0;
      return { price: fallback > 0 ? String(fallback) : "—", prefix: "", suffix: t.dashboard.egp, multiple: false };
    }
    const min = Math.min(...fees);
    const max = Math.max(...fees);
    if (min === max) return { price: String(min), prefix: "", suffix: t.dashboard.egp, multiple: false };
    return { price: String(min), prefix: isRTL ? "يبدأ من" : "Starts From", suffix: t.dashboard.egp, multiple: true };
  }

  function mapsUrl(clinic: ApiDoctor["clinics"][number]): string {
    if (clinic.lat && clinic.lng)
      return `https://www.google.com/maps/dir/?api=1&destination=${clinic.lat},${clinic.lng}`;
    if (clinic.mapUrl) return clinic.mapUrl;
    const q = encodeURIComponent([clinic.address, clinic.location].filter(Boolean).join(", "));
    return `https://www.google.com/maps/search/?api=1&query=${q}`;
  }

  const detectLocation = useCallback((activateNearMe = false) => {
    if (!navigator.geolocation) {
      showToast(isRTL ? "المتصفح لا يدعم تحديد الموقع" : "Geolocation is not supported by your browser");
      return;
    }
    setIsDetecting(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          setUserCoords({ lat: latitude, lng: longitude });
          if (activateNearMe) {
            setNearMeActive(true);
            setSortBy("nearest");
          }
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`,
            { headers: { "Accept-Language": isRTL ? "ar" : "en" } },
          );
          const data = await res.json();
          const addr = data.address ?? {};
          const sub = addr.suburb ?? addr.neighbourhood ?? addr.quarter ?? addr.village ?? "";
          const city = addr.city ?? addr.town ?? addr.state_district ?? addr.county ?? "";
          setLocationName([sub, city].filter(Boolean).join(", ") || data.display_name?.split(",")[0] || "");
        } catch {
          // silently fail — keep previous value
        } finally {
          setIsDetecting(false);
        }
      },
      () => {
        setIsDetecting(false);
        showToast(
          isRTL
            ? "الرجاء السماح بالوصول إلى موقعك أو اكتب منطقتك يدوياً"
            : "Please allow location access or type your area manually",
        );
      },
      { timeout: 10000 },
    );
  }, [isRTL]);

  useEffect(() => { detectLocation(); }, []);

  const { data: allDoctors = [], isLoading } = useQuery<ApiDoctorWithDist[]>({
    queryKey: ["doctors", nearMeActive ? userCoords : null],
    queryFn: () => getDoctors(nearMeActive && userCoords ? { lat: userCoords.lat, lng: userCoords.lng } : undefined),
  });

  const { data: specialties = [] } = useQuery({
    queryKey: ["specialties"],
    queryFn: getSpecialties,
  });

  const { data: cities = [] } = useQuery<ApiCity[]>({
    queryKey: ["cities"],
    queryFn: getCities,
  });

  const { data: areas = [] } = useQuery<ApiArea[]>({
    queryKey: ["areas", selectedCityId],
    queryFn: () => getAreas(selectedCityId ?? undefined),
    enabled: selectedCityId !== null,
  });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (doctorName.trim()) params.set("q", doctorName.trim());
    if (specialty) params.set("specialty", specialty);
    if (selectedCityId) params.set("cityId", String(selectedCityId));
    if (selectedAreaId) params.set("areaId", String(selectedAreaId));
    if (selectedMedicalCenterId) params.set("medicalCenterId", String(selectedMedicalCenterId));
    if (nearMeActive && userCoords) {
      params.set("lat", String(userCoords.lat));
      params.set("lng", String(userCoords.lng));
    }
    setLocation(`/search?${params.toString()}`);
  };

  const sortedDoctors = useMemo(() => {
    return [...allDoctors].sort((a, b) => {
      if (sortBy === "nearest") {
        if (a.distanceKm == null && b.distanceKm == null) return 0;
        if (a.distanceKm == null) return 1;
        if (b.distanceKm == null) return -1;
        return a.distanceKm - b.distanceKm;
      }
      if (sortBy === "rating") return b.rating - a.rating;
      if (sortBy === "fee") return a.fee - b.fee;
      return 0;
    });
  }, [allDoctors, sortBy]);

  return (
    <Layout>
      <div className={`min-h-screen font-sans pb-20 ${isTenant ? "bg-background" : "bg-white"}`}>
        {/* Header: Location & Search */}
        <header className={`pt-2 pb-4 px-4 shadow-md ${isTenant ? 'tenant-hero' : 'bg-[#0F172A]'}`}>
          <div className="max-w-5xl mx-auto flex flex-col gap-1.5">
            {/* Top row: badge left, location right */}
            <div className="flex items-center justify-between">
              {!isTenant && <div className="inline-flex items-center gap-2 border rounded-full px-4 py-1.5 bg-[#1E293B] border-[#334155]">
                <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse shrink-0" />
                <span className={`text-xs tracking-wide font-light ${isTenant ? 'opacity-70' : 'text-gray-300'}`}>
                  {isRTL ? "المنصة الطبية الأولى في مصر" : "Egypt's #1 Medical Booking Platform"}
                </span>
              </div>}
              {/* Location indicator */}
              <div className={`inline-flex gap-1 border px-2 py-0.5 rounded-full backdrop-blur-sm justify-start items-center font-light text-[15px] ${isTenant ? 'bg-background/70 border-border' : 'bg-[#1E293B]/80 border-[#334155] text-white'}`}>
                <Navigation className={`w-3 h-3 ${isTenant ? 'text-accent fill-accent/20' : 'text-[#D4A853] fill-[#D4A853]/20'}`} />
                <div className="flex flex-col">
                  <span className={`text-[8px] font-medium leading-none ${isTenant ? 'text-primary-foreground/60' : 'text-gray-400'}`}>
                    {isRTL ? "الموقع الحالي" : "Current Location"}
                  </span>
                  <span className="text-[10px] tracking-wide font-light">
                    {isDetecting
                      ? (isRTL ? "جاري التحديد..." : "Detecting...")
                      : locationName || (isRTL ? "غير محدد" : "Unknown")}
                  </span>
                </div>
                <button
                  onClick={() => detectLocation()}
                  disabled={isDetecting}
                  className={`ml-1 pl-1 border-l text-[8px] tracking-wide uppercase transition-colors disabled:opacity-50 font-light ${isTenant ? 'border-primary-foreground/20 text-accent hover:opacity-80' : 'border-[#334155] text-[#D4A853] hover:text-[#C49A48]'}`}
                >
                  {isDetecting
                    ? isRTL ? "..." : "..."
                    : isRTL ? "تحديث" : "Refresh"}
                </button>
              </div>
            </div>

            {/* Hero Text */}
            <div className="text-center py-1">
              {isTenant ? (
                <>
                  <h1 className={`text-xl sm:text-2xl font-extrabold leading-tight mb-1.5 ${isTenant ? '' : 'text-white'}`}>
                    {isRTL ? (branding?.nameAr || branding?.name) : branding?.name}
                  </h1>
                  {content?.welcomeEn && (
                    <p className={`text-sm sm:text-base max-w-xl mx-auto leading-relaxed whitespace-pre-line ${isTenant ? 'opacity-70' : 'text-gray-400'}`}>
                      {isRTL ? (content.welcomeAr || content.welcomeEn) : content.welcomeEn}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <h1 className="text-xl sm:text-2xl font-extrabold text-white leading-tight mb-1.5">
                    {isRTL ? (
                      <>
                        ابحث واحجز مع{" "}
                        <span className="text-[#D4A853]">أفضل الأطباء</span>{" "}
                        في مصر
                      </>
                    ) : (
                      <>
                        Find &amp; Book the{" "}
                        <span className="text-[#D4A853]">Best Doctors</span>{" "}
                        in Egypt
                      </>
                    )}
                  </h1>
                  <p className="text-sm sm:text-base text-gray-400 max-w-xl mx-auto leading-relaxed">
                    {isRTL
                      ? `تواصل مع ${clinicsValue} عيادة موثقة.`
                      : `Connect with ${clinicsValue} verified medical professionals.`}
                  </p>
                </>
              )}
            </div>

            {/* Single Pill Search */}
            <form
              onSubmit={handleSearch}
              className="bg-white rounded-2xl sm:rounded-full p-1.5 flex flex-col sm:flex-row items-stretch sm:items-center shadow-[0_8px_30px_rgba(0,0,0,0.2)]"
            >
              {/* Doctor / clinic search input */}
              <div className="flex items-center flex-1 h-9 pl-4">
                <Search className="w-4 h-4 text-gray-400 shrink-0" />
                <input
                  type="text"
                  placeholder={
                    isRTL
                      ? "ابحث عن الأطباء، التخصصات، أو العيادات..."
                      : "Search doctors, specialties, or clinics..."
                  }
                  className={`flex-1 bg-transparent border-none outline-none px-3 text-sm font-medium placeholder:font-normal placeholder:text-gray-400 w-full ${isTenant ? 'text-primary' : 'text-[#0F172A]'}`}
                  value={doctorName}
                  onChange={(e) => setDoctorName(e.target.value)}
                />
              </div>

              {/* Divider 1 */}
              <div className="hidden sm:block h-6 w-[1px] bg-gray-200 mx-1 shrink-0" />

              {/* Specialty dropdown */}
              <SearchableSelect
                className="sm:w-40"
                icon={<HeartPulse className="w-3.5 h-3.5 text-gray-400" />}
                options={specialties.map((s) => ({ value: s.name, label: t.specialties[s.name] ?? s.name }))}
                value={specialty || null}
                onChange={(v) => setSpecialty((v as string) ?? "")}
                placeholder={isRTL ? "التخصص" : "Specialty"}
              />

              {/* Divider 2 */}
              <div className="hidden sm:block h-6 w-[1px] bg-gray-200 mx-1 shrink-0" />

              {/* City dropdown */}
              <SearchableSelect
                className="sm:w-36"
                icon={<MapPin className="w-3.5 h-3.5 text-gray-400" />}
                options={cities.map((c) => ({ value: c.id, label: isRTL ? c.nameAr : c.name }))}
                value={selectedCityId}
                onChange={(v) => { setSelectedCityId(v ? Number(v) : null); setSelectedAreaId(null); }}
                placeholder={isRTL ? "المدينة" : "City"}
              />

              {/* Divider 3 */}
              <div className="hidden sm:block h-6 w-[1px] bg-gray-200 mx-1 shrink-0" />

              {/* Area dropdown — only when areas are loaded */}
              <SearchableSelect
                className="sm:w-36"
                icon={<MapPin className="w-3.5 h-3.5 text-gray-400" />}
                options={areas.map((a) => ({ value: a.id, label: isRTL ? a.nameAr : a.name }))}
                value={selectedAreaId}
                onChange={(v) => setSelectedAreaId(v ? Number(v) : null)}
                placeholder={isRTL ? "المنطقة" : "Area"}
                disabled={!selectedCityId}
              />

              {/* Medical center */}
              <div className="hidden sm:block h-6 w-[1px] bg-gray-200 mx-1 shrink-0" />
              <SearchableSelect
                className="sm:w-44"
                icon={<Building2 className="w-3.5 h-3.5 text-gray-400" />}
                options={medicalCenterOptions}
                value={selectedMedicalCenterId}
                onChange={(v) => setSelectedMedicalCenterId(v ? Number(v) : null)}
                placeholder={isRTL ? "المركز الطبي" : "Medical Center"}
              />

              {/* Divider 5 */}
              <div className="hidden sm:block h-6 w-[1px] bg-gray-200 mx-1 shrink-0" />

              {/* Near Me button */}
              <button
                type="button"
                onClick={() => {
                  if (nearMeActive) {
                    setNearMeActive(false);
                    setSortBy("rating");
                  } else {
                    if (userCoords) {
                      setNearMeActive(true);
                      setSortBy("nearest");
                    } else {
                      detectLocation(true);
                    }
                  }
                }}
                disabled={isDetecting}
                className={`flex items-center gap-1.5 h-9 px-3 rounded-full text-sm font-semibold transition-colors disabled:opacity-50 shrink-0 whitespace-nowrap border-t sm:border-t-0 border-gray-100 ${
                  nearMeActive
                    ? (isTenant ? "bg-accent text-accent-foreground" : "bg-[#D4A853] text-white hover:bg-[#C49A48]")
                    : "text-slate-600 bg-slate-100 hover:bg-slate-200"
                }`}
              >
                <LocateFixed className={`w-3.5 h-3.5 shrink-0 ${nearMeActive ? (isTenant ? "text-accent-foreground" : "text-white") : "text-slate-500"}`} />
                {isRTL ? "بالقرب مني" : "Near Me"}
                {nearMeActive && <span className="w-1.5 h-1.5 rounded-full bg-white/80 animate-pulse" />}
              </button>

              {/* Find Doctors */}
              <Button
                type="submit"
                className={`font-bold rounded-xl sm:rounded-full px-6 h-9 mt-1.5 sm:mt-0 sm:ml-1.5 transition-colors shadow-sm flex items-center justify-center gap-2 text-sm border-none shrink-0 ${isTenant ? 'bg-accent text-accent-foreground hover:opacity-90' : 'bg-[#D4A853] text-[#0F172A] hover:bg-[#C49A48]'}`}
              >
                {isRTL ? "ابحث" : "Find Doctors"}
              </Button>
            </form>
          </div>
        {/* Location toast */}
        {locationToast && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-slate-900 text-white text-sm px-4 py-3 rounded-xl shadow-xl border border-slate-700 animate-in fade-in slide-in-from-bottom-4 duration-300 max-w-sm text-center">
            <LocateFixed className="w-4 h-4 text-[#D4A853] shrink-0" />
            {locationToast}
          </div>
        )}

        </header>

        {/* Stats Strip */}
        {!isTenant && (
          <div className="bg-[#1E293B] border-b border-[#334155] py-1.5">
            <div className="max-w-5xl mx-auto px-4 flex flex-wrap justify-center sm:justify-between items-center text-xs sm:text-sm text-gray-300 gap-x-8 gap-y-4">
              {STATIC_STATS.map((s) => (
                <div key={s.label} className="flex items-center gap-2 tracking-wide">
                  <span className="text-[#D4A853] font-bold">
                    {s.key === "clinics" ? clinicsValue : s.key === "govs" ? citiesValue : s.value}
                  </span>
                  <span className="font-medium text-gray-400 uppercase text-[11px] sm:text-xs tracking-wider">
                    {isRTL ? s.labelAr : s.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}


        {/* Browse by Specialty — grid only, no header text */}
        {specialties.length > 0 && (() => {
          const SPECIALTY_ICON: Record<string, LucideIcon> = {
            neurology: Brain,
            cardiology: Heart,
            dentistry: Smile,
            ophthalmology: Eye,
            orthopedics: Bone,
            dermatology: Sparkles,
            pediatrics: Baby,
            oncology: Microscope,
            general: Stethoscope,
            "general medicine": Stethoscope,
            "internal medicine": Stethoscope,
            pulmonology: Wind,
            endocrinology: FlaskConical,
            psychiatry: Pill,
            gynecology: Flower2,
            urology: Droplets,
            gastroenterology: Activity,
            nephrology: Droplets,
            rheumatology: Activity,
            radiology: Scan,
            ent: Brain,
          };
          const countBySpecialty: Record<string, number> = {};
          allDoctors.forEach(d => {
            if (d.specialty) countBySpecialty[d.specialty.toLowerCase()] = (countBySpecialty[d.specialty.toLowerCase()] ?? 0) + 1;
          });
          return (
            <div className={`pt-5 pb-8 sm:pt-6 sm:pb-12 ${isTenant ? 'bg-background text-foreground border-y border-border' : 'bg-[#0F172A]'}`}>
              <div className="max-w-5xl mx-auto px-4">

                  {/* Header — single compact row */}
                  <div className={`flex items-center justify-between pb-2 ${isRTL ? "flex-row-reverse" : ""}`}>
                    <div className={`flex items-center gap-2 ${isRTL ? "flex-row-reverse" : ""}`}>
                      <div className={`h-px w-5 ${isTenant ? 'bg-accent' : 'bg-[#D4A853]'}`} />
                      <p className={`text-[10px] font-black uppercase tracking-[0.2em] ${isTenant ? 'text-accent' : 'text-[#D4A853]'}`}>
                        {isRTL ? "التخصصات الطبية" : "Medical Specialties"}
                      </p>
                    </div>
                    <button
                      onClick={() => setLocation("/search")}
                      className={`flex items-center gap-1 text-[10px] font-black uppercase tracking-[0.2em] hover:opacity-70 transition-opacity ${isRTL ? "flex-row-reverse" : ""} ${isTenant ? 'text-accent' : 'text-[#D4A853]'}`}
                    >
                      {isRTL ? "عرض الكل" : "View all"}
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Gold gradient divider */}
                  <div className={`h-[1px] w-full mb-4 sm:mb-5 bg-gradient-to-r ${
                    isRTL
                      ? (isTenant ? "from-transparent via-accent/40 to-accent/60" : "from-transparent via-slate-700/40 to-yellow-500/60")
                      : (isTenant ? "from-accent/60 via-accent/40 to-transparent" : "from-yellow-500/60 via-slate-700/40 to-transparent")
                  }`} />

                  {/* Grid — 2 cols mobile, 3 tablet, 4 desktop */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 sm:gap-2.5">
                  {specialties.map((sp) => {
                    const key = sp.name.toLowerCase();
                    const Icon = SPECIALTY_ICON[key] ?? Stethoscope;
                    const count = countBySpecialty[key] ?? 0;
                    return (
                      <button
                        key={sp.id}
                        onClick={() => setLocation(`/search?specialty=${encodeURIComponent(sp.name)}`)}
                        className={`group relative rounded-xl p-2.5 sm:p-3.5 flex items-center sm:items-start gap-2 sm:gap-3 text-left transition-all duration-200 border hover:-translate-y-px hover:shadow-lg active:scale-[0.97] ${isRTL ? "flex-row-reverse text-right" : ""} ${
                          isTenant
                            ? "border-border bg-card text-card-foreground shadow-sm hover:bg-primary/5 hover:border-primary/30 hover:shadow-md"
                            : "border-white/[0.06] bg-white/[0.04] hover:bg-[#D4A853]/8 hover:border-[#D4A853]/35 hover:shadow-[#D4A853]/8"
                        }`}
                      >
                        <div className={`shrink-0 w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition-all duration-200 ${isTenant ? 'bg-accent/10 group-hover:bg-accent/20' : 'bg-[#D4A853]/12 group-hover:bg-[#D4A853]/22'}`}>
                          <Icon className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isTenant ? 'text-accent' : 'text-[#D4A853]'}`} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className={`text-[11px] sm:text-[13px] font-bold leading-snug truncate ${isTenant ? 'text-card-foreground' : 'text-white'}`}>
                            {isRTL ? sp.nameAr : sp.name}
                          </p>
                          <span className={`inline-block mt-0.5 sm:mt-1 text-[9px] sm:text-[10px] font-semibold rounded-full px-1.5 py-px ${isTenant ? 'text-accent/80 bg-accent/10' : 'text-[#D4A853]/70 bg-[#D4A853]/8'}`}>
                            {count} {isRTL ? "طبيب" : count === 1 ? "doctor" : "doctors"}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Main List */}
        <main className="max-w-5xl mx-auto px-3 sm:px-4 py-4 sm:py-5">
          <div className="flex items-center justify-between mb-3 sm:mb-4">
            <h1 className={`text-sm font-semibold flex items-center gap-2 ${isTenant ? 'text-primary' : 'text-[#0F172A]'}`}>
              {nearMeActive
                ? (isRTL ? "الأطباء الأقرب إليك" : "Doctors Near You")
                : (isRTL ? "الأطباء المتاحون" : "Available Doctors")}
              {nearMeActive && (
                <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${isTenant ? 'bg-accent/10 text-accent border-accent/30' : 'bg-[#D4A853]/10 text-[#8B6914] border-[#D4A853]/30'}`}>
                  <LocateFixed className="w-2.5 h-2.5" />
                  {isRTL ? "بالقرب مني" : "Near Me"}
                </span>
              )}
            </h1>
            <div className="flex items-center gap-2 text-xs font-medium text-gray-500">
              <span className={isTenant ? 'text-primary' : 'text-[#0F172A]'}>
                {isRTL ? "ترتيب:" : "Sort by:"}
              </span>
              <select
                className={`bg-transparent border-none outline-none cursor-pointer font-bold ${isTenant ? 'text-primary' : 'text-[#0F172A]'}`}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
              >
                {nearMeActive && (
                  <option value="nearest">{isRTL ? "الأقرب" : "Nearest"}</option>
                )}
                <option value="rating">
                  {isRTL ? "الأعلى تقييماً" : "Highest Rated"}
                </option>
                <option value="fee">
                  {isRTL ? "أقل رسوم" : "Lowest Fee"}
                </option>
              </select>
            </div>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="bg-white rounded-xl p-4 border border-gray-200 animate-pulse h-32" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {sortedDoctors.map((doc) => (
                <div
                  key={doc.id}
                  className="bg-white rounded-2xl overflow-hidden shadow-sm hover:shadow-lg transition-all duration-200 w-full"
                  style={{ border: "1px solid #EBEBF5" }}
                >
                  {/* ── Zone 1: Info row ── */}
                  <div className="flex items-center gap-4 px-5 pt-4 pb-3">

                    {/* Avatar + gold rating badge */}
                    <div className="relative shrink-0">
                      <img
                        src={doc.image}
                        className="w-14 h-14 rounded-2xl object-cover shadow-md"
                        style={{ background: isTenant ? "hsl(var(--primary))" : "#0F172A" }}
                        alt={doc.name}
                      />
                      <div
                        className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full px-2 py-0.5 flex items-center gap-0.5 shadow whitespace-nowrap"
                        style={{ background: isTenant ? "hsl(var(--accent))" : "#D4A853" }}
                      >
                        <Star className={`w-2.5 h-2.5 fill-current ${isTenant ? 'text-accent-foreground' : 'text-white'}`} />
                        <span className={`text-[9px] font-black ${isTenant ? 'text-accent-foreground' : 'text-white'}`}>{doc.rating}</span>
                      </div>
                    </div>

                    {/* Doctor info */}
                    <div className="flex-1 min-w-0">
                      <Link href={`/profile/${doc.id}`}>
                        <h3 className={`text-sm font-extrabold text-slate-900 truncate transition-colors cursor-pointer ${isTenant ? 'hover:text-primary' : 'hover:text-[#D4A853]'}`}>
                          {isRTL
                            ? `د. ${(doc.nameAr || doc.name).replace(/^(د\.\s*|Dr\.\s*)/i, "")}`
                            : `Dr. ${doc.name.replace(/^(Dr\.\s*|د\.\s*)/i, "")}`
                          }
                        </h3>
                      </Link>
                      <p className="text-[11px] font-medium text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <span>{isRTL ? (doc.specialtyAr || t.specialties[doc.specialty] || doc.specialty) : (t.specialties[doc.specialty] ?? doc.specialty)}</span>
                        {doc.reviewsCount > 0 && (
                          <>
                            <span className="text-slate-300">·</span>
                            <Link
                              href={`/profile/${doc.id}#reviews`}
                              onClick={e => e.stopPropagation()}
                              className={`hover:underline font-semibold whitespace-nowrap ${isTenant ? 'text-accent' : 'text-[#D4A853]'}`}
                            >
                              {doc.reviewsCount} {isRTL ? "تقييم" : "reviews"}
                            </Link>
                          </>
                        )}
                        {doc.distance && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="inline-flex items-center gap-0.5 text-emerald-600 font-semibold whitespace-nowrap">
                              <Navigation className="w-2.5 h-2.5" />
                              {doc.distance}
                            </span>
                          </>
                        )}
                      </p>

                      {/* Poly clinic / medical center affiliation badge */}
                      {(doc.polyClinic || doc.affiliatedCenter) && (
                        <div className="flex items-center gap-1 mt-1">
                          <Building2 className="w-2.5 h-2.5 text-violet-500 shrink-0" />
                          <span className="text-[10px] font-semibold text-violet-600 truncate">
                            {doc.polyClinic
                              ? (isRTL ? (doc.polyClinic.nameAr ?? doc.polyClinic.name) : doc.polyClinic.name)
                              : (isRTL ? (doc.affiliatedCenter!.nameAr ?? doc.affiliatedCenter!.name) : doc.affiliatedCenter!.name)}
                          </span>
                        </div>
                      )}

                      {/* Clinic pills inline */}
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {doc.clinics.length === 0 && (
                          <span className="text-[10px] text-slate-400 italic">
                            {isRTL ? "لا توجد عيادات" : "No clinics"}
                          </span>
                        )}
                        {doc.clinics.map((clinic, ci) => {
                          const phoneVisible = shownPhones.get(doc.id)?.has(ci) ?? false;
                          const hasPhone = Boolean(clinic.phone);
                          return (
                            <div key={clinic.id} className="flex items-center gap-0.5">
                              <a
                                href={mapsUrl(clinic)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={e => e.stopPropagation()}
                                className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[9px] font-semibold transition-colors ${isTenant ? 'bg-accent/10 text-accent border border-accent/20' : ''}`}
                                style={isTenant ? {} : { background: "#F3F0E8", color: "#8B6914" }}
                              >
                                <MapPin className="w-2 h-2 shrink-0" />
                                {clinic.location || doc.location}
                              </a>
                              {hasPhone && (
                                <button
                                  type="button"
                                  onClick={e => { e.stopPropagation(); togglePhone(doc.id, ci); }}
                                  className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[9px] font-medium transition-colors ${
                                    phoneVisible
                                      ? "bg-green-100 text-green-700"
                                      : "bg-slate-100 hover:bg-green-50 hover:text-green-700 text-slate-400"
                                  }`}
                                >
                                  <Phone className="w-2 h-2 shrink-0" />
                                  {phoneVisible && (
                                    <a
                                      href={`tel:${clinic.phone}`}
                                      onClick={e => e.stopPropagation()}
                                      className="hover:underline"
                                    >
                                      {clinic.phone}
                                    </a>
                                  )}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Fee */}
                    {(() => {
                      const pricing = getPricingInfo(doc);
                      return (
                        <div className="text-right shrink-0 self-start">
                          {pricing.prefix && (
                            <p className="text-[10px] font-normal text-slate-400 leading-tight">{pricing.prefix}</p>
                          )}
                          <p className="text-xl font-black text-slate-900 leading-tight">{pricing.price}</p>
                          <p className="text-[10px] text-slate-400 -mt-0.5">{pricing.suffix}</p>
                        </div>
                      );
                    })()}
                  </div>

                  {/* ── Zone 2: Action bar ── */}
                  {(() => {
                    const pricing = getPricingInfo(doc);
                    return (
                      <div className="flex border-t border-slate-100">
                        <Link href={`/profile/${doc.id}`} className="flex-1">
                          <button className="w-full py-2.5 text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-colors">
                            {isRTL ? "عرض الملف" : "View Profile"}
                          </button>
                        </Link>
                        <div className="w-px bg-slate-100" />
                        <Link href={`/doctor/${doc.id}`} className="flex-[2]">
                            <button
                              className={`w-full py-2.5 text-xs font-bold transition-all hover:opacity-90 active:scale-[0.98] ${isTenant ? 'bg-primary text-primary-foreground' : 'text-white'}`}
                              style={isTenant ? {} : { background: "linear-gradient(135deg, #1E293B, #0F172A)" }}
                            >
                              {isRTL ? "احجز موعد" : "Book Appointment"}
                            </button>
                          </Link>
                      </div>
                    );
                  })()}

                </div>
              ))}
            </div>
          )}

          <div className="mt-8 text-center">
            <Button
              variant="outline"
              className="px-6 py-3 rounded-xl border-gray-300 text-gray-600 font-semibold text-sm hover:bg-white transition-colors bg-transparent h-auto"
              onClick={() => setLocation("/search")}
            >
              {isRTL ? "تحميل المزيد من الأطباء" : "Load More Doctors"}
            </Button>
          </div>

          {/* Medical Centers Directory */}
          {!isTenant && medicalCenters.length > 0 && (
            <div className="mt-10">
              <div className="flex items-center justify-between mb-3 sm:mb-4">
                <h1 className={`text-sm font-semibold flex items-center gap-2 ${isTenant ? 'text-primary' : 'text-[#0F172A]'}`}>
                  {isRTL ? "المراكز الطبية المسجلة" : "Registered Medical Centers"}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 mb-4">
                <span className="text-xs font-semibold text-gray-500 me-1">
                  {isRTL ? "فلترة حسب الخدمة:" : "Filter by service:"}
                </span>
                {serviceOptions.map((opt) => {
                  const active = centerServiceFilters.has(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleCenterServiceFilter(opt.id)}
                      className={`text-xs font-semibold rounded-full px-3 py-1 border transition-colors ${
                        active
                          ? (isTenant ? 'bg-primary text-primary-foreground border-primary' : "bg-[#0F172A] text-white border-[#0F172A]")
                          : "bg-white text-gray-600 border-gray-300 hover:border-gray-400"
                      }`}
                    >
                      {isRTL ? opt.nameAr : opt.name}
                    </button>
                  );
                })}
                {centerServiceFilters.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setCenterServiceFilters(new Set())}
                    className={`text-xs font-semibold underline ms-1 ${isTenant ? 'text-accent' : 'text-[#8B6914]'}`}
                  >
                    {isRTL ? "مسح الفلتر" : "Clear filter"}
                  </button>
                )}
              </div>

              {filteredMedicalCenters.length === 0 ? (
                <p className="text-sm text-gray-500 py-6 text-center">
                  {isRTL ? "لا توجد مراكز طبية تقدم هذه الخدمة" : "No medical centers offer this service"}
                </p>
              ) : (
              <div className="space-y-3">
                {filteredMedicalCenters.map((center) => (
                  <div
                    key={center.id}
                    className="bg-white rounded-2xl overflow-hidden shadow-sm hover:shadow-lg transition-all duration-200 w-full p-4 sm:p-5 flex flex-col sm:flex-row gap-4 sm:items-center"
                    style={{ border: "1px solid #EBEBF5" }}
                  >
                    {/* Logo / Icon */}
                    <div className="shrink-0">
                      {center.image ? (
                        <img
                          src={center.image}
                          alt={center.name}
                          className="w-16 h-16 rounded-2xl object-cover shadow-md"
                          style={{ background: isTenant ? "hsl(var(--primary))" : "#0F172A" }}
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-2xl flex items-center justify-center shadow-md" style={{ background: isTenant ? "hsl(var(--primary))" : "#0F172A" }}>
                          <Building2 className={`w-7 h-7 ${isTenant ? 'text-accent' : 'text-[#D4A853]'}`} />
                        </div>
                      )}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <Link href={`/medical-center/${center.id}`}>
                        <h3 className={`text-base font-extrabold text-slate-900 truncate transition-colors cursor-pointer ${isTenant ? 'hover:text-primary' : 'hover:text-[#D4A853]'}`}>
                          {isRTL && center.nameAr ? center.nameAr : center.name}
                        </h3>
                      </Link>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-gray-500">
                        {center.cityName && (
                          <span className="flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            {isRTL && center.cityNameAr ? center.cityNameAr : center.cityName}
                          </span>
                        )}
                        <span className="flex items-center gap-1">
                          <Users className="w-3 h-3" />
                          {center.doctorsCount} {isRTL ? "طبيب" : center.doctorsCount === 1 ? "doctor" : "doctors"}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {(center.address || center.cityName) && (
                          <a
                            href={
                              center.lat != null && center.lng != null
                                ? `https://www.google.com/maps/dir/?api=1&destination=${center.lat},${center.lng}`
                                : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([center.address, center.cityName].filter(Boolean).join(", "))}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-[11px] bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-md px-2 py-0.5 font-medium transition-colors cursor-pointer"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MapPin className="h-2.5 w-2.5 shrink-0" />
                            {center.address
                              ? `${center.address}${center.cityName ? `, ${isRTL && center.cityNameAr ? center.cityNameAr : center.cityName}` : ""}`
                              : isRTL && center.cityNameAr
                              ? center.cityNameAr
                              : center.cityName}
                          </a>
                        )}
                        {userCoords && center.lat != null && center.lng != null && (() => {
                          const dKm = haversineKm(userCoords.lat, userCoords.lng, center.lat, center.lng);
                          const dLabel = dKm < 1 ? `${Math.round(dKm * 1000)} m` : `${dKm.toFixed(1)} km`;
                          return (
                            <span className="inline-flex items-center gap-0.5 text-[11px] bg-emerald-50 text-emerald-700 rounded-md px-2 py-0.5 font-medium">
                              <Navigation className="h-2.5 w-2.5 shrink-0" />
                              {dLabel}
                            </span>
                          );
                        })()}
                        {center.phone && (
                          <a
                            href={`tel:${center.phone}`}
                            className="inline-flex items-center gap-0.5 text-[11px] bg-green-50 hover:bg-green-100 text-green-700 rounded-md px-2 py-0.5 font-medium transition-colors"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Phone className="h-2.5 w-2.5 shrink-0" />
                            {center.phone}
                          </a>
                        )}
                      </div>

                      {center.specialties.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2.5">
                          {center.specialties.slice(0, 6).map((sp, i) => (
                            <span
                              key={i}
                              className={`inline-block text-[10px] font-semibold rounded-full px-2 py-0.5 border ${isTenant ? 'text-accent bg-accent/10 border-accent/30' : 'text-[#8B6914] bg-[#D4A853]/10 border-[#D4A853]/30'}`}
                            >
                              {isRTL && sp.nameAr ? sp.nameAr : sp.name}
                            </span>
                          ))}
                        </div>
                      )}

                      {center.services && center.services.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {center.services.map((svc) => (
                            <span
                              key={svc.id}
                              className="inline-block text-[10px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded-full px-2 py-0.5"
                            >
                              {isRTL ? svc.nameAr : svc.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Action */}
                    <div className="shrink-0">
                      <Button
                        variant="outline"
                        className="px-5 py-2 rounded-xl border-gray-300 text-gray-600 font-semibold text-xs hover:bg-white transition-colors bg-transparent h-auto"
                        onClick={() => setLocation(`/search?medicalCenterId=${center.id}`)}
                      >
                        {isRTL ? "عرض الأطباء" : "View Doctors"}
                        <ChevronRight className="w-3 h-3 ms-1" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              )}
            </div>
          )}
        </main>
      </div>
    </Layout>
  );
}
