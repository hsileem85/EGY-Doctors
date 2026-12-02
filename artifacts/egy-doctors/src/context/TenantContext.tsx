import React, { createContext, useContext, useEffect, ComponentProps } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link as WouterLink, Router as WouterRouter, useLocation as useWouterLocation, useSearch } from "wouter";
import { portalPath, selectedTenant } from "@/lib/tenantRouting";
import { getTenantContext, type TenantContext as ITenantContext } from "@/lib/api";
import { resolveTenantTheme, tenantThemeVariables } from "@/lib/tenantTheme";

const TenantContext = createContext<ITenantContext | null>(null);

export function useTenantLocation() {
  const [location, setLocationBase] = useWouterLocation();
  const setLocation = (path: string, options?: { replace?: boolean }) => {
    let finalPath = path;
    if (typeof window !== "undefined") {
      const searchParams = new URLSearchParams(window.location.search);
      const previewTenant = searchParams.get("preview_tenant");
      if (previewTenant && !finalPath.includes("preview_tenant=")) {
        const sep = finalPath.includes("?") ? "&" : "?";
        finalPath = `${finalPath}${sep}preview_tenant=${encodeURIComponent(previewTenant)}`;
      }
    }
    setLocationBase(finalPath, options);
  };
  return [location, setLocation] as const;
}

export function TenantLink(props: ComponentProps<typeof WouterLink> & { href?: string }) {
  const { href, ...rest } = props;
  
  let finalHref = href;
  if (typeof window !== "undefined" && finalHref && typeof finalHref === "string") {
    const searchParams = new URLSearchParams(window.location.search);
    const previewTenant = searchParams.get("preview_tenant");
    if (previewTenant && !finalHref.includes("preview_tenant=")) {
      const sep = finalHref.includes("?") ? "&" : "?";
      finalHref = `${finalHref}${sep}preview_tenant=${encodeURIComponent(previewTenant)}`;
    }
  }

  return <WouterLink href={finalHref!} {...rest as any} />;
}

const ALLOWED_FONTS = new Set([
  "Inter", "Plus Jakarta Sans", "Cairo", "Poppins", "Changa", "Tajawal", "Roboto"
]);

export function TenantProvider({ children }: { children: React.ReactNode }) {
  const [location, navigate] = useWouterLocation();
  const search = useSearch();
  const portal = portalPath(location);
  const slug = selectedTenant(location, search);

  const { data: tenantData, isPending, isError, refetch } = useQuery({
    queryKey: ["tenantContext", slug],
    queryFn: () => getTenantContext(slug),
    retry: false,
    staleTime: 5 * 60 * 1000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: "always",
  });

  useEffect(() => {
    if (!portal || !tenantData?.tenant?.isTenant || !tenantData.tenant.slug) return;
    const canonicalPrefix = `/t/${encodeURIComponent(tenantData.tenant.slug)}`;
    if (portal.prefix === canonicalPrefix) return;
    navigate(`${canonicalPrefix}${location.slice(portal.prefix.length)}${search ? `?${search}` : ""}${window.location.hash}`, { replace: true });
  }, [location, search, tenantData, navigate, portal?.prefix]);

  useEffect(() => {
    if (!tenantData?.tenant?.isTenant || !tenantData.tenant.branding) return;

    const b = tenantData.tenant.branding;

    const theme = resolveTenantTheme(b);
    const themeVariables = tenantThemeVariables(theme);
    Object.entries(themeVariables).forEach(([name, value]) => {
      document.documentElement.style.setProperty(name, value);
    });
    document.documentElement.dataset.tenantTheme = theme.preset;

    // Safely load and apply fonts
    let loadedFonts: FontFace[] = [];

    const applyFonts = async () => {
      let headFont = "Plus Jakarta Sans";
      let bodyFont = "Inter";

      if (b.fontHeading && ALLOWED_FONTS.has(b.fontHeading)) headFont = b.fontHeading;
      if (b.fontBody && ALLOWED_FONTS.has(b.fontBody)) bodyFont = b.fontBody;

      // Handle custom uploaded fonts via FontFace API
      if (b.fontHeadingUrl) {
        try {
          const font = new FontFace("TenantHeadingFont", `url(${b.fontHeadingUrl})`);
          const loaded = await font.load();
          document.fonts.add(loaded);
          loadedFonts.push(loaded);
          headFont = "TenantHeadingFont";
        } catch (e) {
          console.error("Failed to load tenant heading font", e);
        }
      }
      
      if (b.fontBodyUrl) {
        try {
          const font = new FontFace("TenantBodyFont", `url(${b.fontBodyUrl})`);
          const loaded = await font.load();
          document.fonts.add(loaded);
          loadedFonts.push(loaded);
          bodyFont = "TenantBodyFont";
        } catch (e) {
          console.error("Failed to load tenant body font", e);
        }
      }

      const style = document.createElement("style");
      style.id = "tenant-fonts";
      style.textContent = `
        :root {
          --app-font-sans: "${bodyFont}", sans-serif;
        }
        h1, h2, h3, h4, h5, h6 {
          font-family: "${headFont}", sans-serif !important;
        }
        body {
          font-family: "${bodyFont}", sans-serif !important;
        }
      `;
      document.head.appendChild(style);
    };

    void applyFonts();

    // Store default favicon
    const originalFavicon = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
    const defaultFaviconUrl = originalFavicon ? originalFavicon.href : "/favicon.ico";

    // Apply favicon
    if (b.faviconUrl) {
      let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
      if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        document.head.appendChild(link);
      }
      link.href = b.faviconUrl;
    }

    // Apply document title
    const defaultTitle = document.title;
    const appTitle = tenantData.tenant.branding?.name || (tenantData.tenant.slug ? tenantData.tenant.slug.toUpperCase() : "EGY Doctors");
    document.title = appTitle;

    return () => {
      // Cleanup styles on unmount
      const sf = document.getElementById("tenant-fonts");
      if (sf) sf.remove();
      
      Object.keys(themeVariables).forEach(name => document.documentElement.style.removeProperty(name));
      delete document.documentElement.dataset.tenantTheme;
      
      document.title = defaultTitle;

      let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
      if (link) {
        link.href = defaultFaviconUrl;
      }

      loadedFonts.forEach(font => {
        document.fonts.delete(font);
      });
    };
  }, [tenantData]);

  const ctxValue = tenantData?.tenant || { isTenant: false, centerId: null, slug: null, branding: null, content: null, contact: null };

  if (isPending) return <main className="p-8 text-center" aria-busy="true">Loading…</main>;
  if (isError) return <main className="p-8 text-center"><h1>Unable to load the portal</h1><button onClick={() => void refetch()}>Try again</button></main>;
  if (slug && !ctxValue.isTenant) return <main className="p-8 text-center"><h1>Hospital portal not found</h1><p>Check the link or contact the hospital.</p></main>;
  if (location.startsWith("/t/") && !portal) return <main className="p-8 text-center"><h1>Invalid hospital portal link</h1></main>;

  return (
    <TenantContext.Provider value={ctxValue}>
      <WouterRouter base={portal?.prefix || ""}>
        {children}
      </WouterRouter>
    </TenantContext.Provider>
  );
}

export const useTenant = () => useContext(TenantContext);
