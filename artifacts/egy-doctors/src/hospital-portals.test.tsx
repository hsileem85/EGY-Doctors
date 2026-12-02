// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QueryClient } from "@tanstack/react-query";
import type { ApiDoctor } from "./lib/api";

const cacheProbe = vi.hoisted(() => ({ clients: new Set<QueryClient>() }));
// Observe the real App cache boundary without mocking the provider, router,
// HTTP client, listings, cards, or either doctor detail page.
vi.mock("@/components/ui/toaster", async () => {
  const { useQueryClient } = await import("@tanstack/react-query");
  return { Toaster: () => { cacheProbe.clients.add(useQueryClient()); return null; } };
});

import App, { queryClient } from "./App";

function fixtures() {
  const hospitals = [
    { id: 91001, slug: "fixture-hospital-alpha", name: "Fixture Alpha Hospital" },
    { id: 91002, slug: "fixture-hospital-beta", name: "Fixture Beta Hospital" },
  ];
  const doctors: ApiDoctor[] = hospitals.map((hospital, index) => ({
    id: 92001 + index, name: `Fixture ${index === 0 ? "Alpha" : "Beta"} Doctor`,
    nameAr: "", specialty: "Cardiology", specialtyAr: "", location: "Cairo",
    cityName: "Cairo", cityNameAr: "", bio: `${hospital.name} doctor biography`,
    image: "/fixture-doctor.png", fee: 300, experience: 10, rating: 5,
    reviews: 0, reviewsCount: 0, accountStatus: "approved", mapUrl: "", distance: "",
    clinics: [], reviewList: [], affiliatedCenter: { id: hospital.id, name: hospital.name, nameAr: null },
  }));
  return { hospitals, doctors };
}

let data: ReturnType<typeof fixtures>;
let requests: URL[];
let unexpectedRequests: string[];
let holdAlphaList: boolean;
let releaseAlphaList: (() => void) | undefined;
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  data = fixtures();
  requests = [];
  unexpectedRequests = [];
  holdAlphaList = false;
  releaseAlphaList = undefined;
  localStorage.clear();
  localStorage.setItem("egy-lang", "en");
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity, gcTime: Infinity } });
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("matchMedia", () => ({ matches: false, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  Object.defineProperty(document, "fonts", { configurable: true, value: { add: vi.fn(), delete: vi.fn() } });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), window.location.origin);
    requests.push(url);
    const slug = url.searchParams.get("preview_tenant");
    const hospital = data.hospitals.find(row => row.slug === slug);
    if (url.pathname === "/api/tenant/context") {
      return response({ tenant: hospital ? {
        isTenant: true, centerId: hospital.id, slug: hospital.slug,
        branding: { name: hospital.name, themePreset: "clean", headerStyle: "light" }, content: {}, contact: null,
      } : { isTenant: false, centerId: null, slug: null, branding: null, content: null, contact: null } });
    }
    if (url.pathname === "/api/doctors") {
      if (holdAlphaList && hospital?.id === 91001) {
        await new Promise<void>(resolve => { releaseAlphaList = resolve; });
      }
      const rows = hospital ? data.doctors.filter(row => row.affiliatedCenter?.id === hospital.id) : data.doctors;
      return response(rows);
    }
    const detail = /^\/api\/doctors\/(\d+)$/.exec(url.pathname);
    if (detail) {
      const doctor = data.doctors.find(row => row.id === Number(detail[1]));
      return doctor && (!hospital || doctor.affiliatedCenter?.id === hospital.id)
        ? response(doctor) : response({ error: "Doctor not found" }, 404);
    }
    if (["/api/specialties", "/api/cities", "/api/areas", "/api/services", "/api/medical-centers/directory", "/api/magazine/posts", "/api/appointments/slots"].includes(url.pathname)) return response([]);
    if (url.pathname === "/api/settings/contact") return response({});
    if (url.pathname === "/api/wallet") return response({ error: "Unauthorized" }, 401);
    if (url.pathname === "/api/stats") return response({ clinicsCount: 2, citiesWithClinics: 1 });
    unexpectedRequests.push(url.pathname);
    throw new Error(`Unconfigured fixture endpoint: ${url.pathname}`);
  }));
});

afterEach(() => {
  releaseAlphaList?.();
  cleanup();
  for (const client of cacheProbe.clients) client.clear();
  cacheProbe.clients.clear();
  queryClient.clear();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  expect(unexpectedRequests).toEqual([]);
});

function navigate(path: string) {
  act(() => { window.history.pushState(null, "", path); });
}

async function expectOnlyDoctor(index: number) {
  await screen.findByText(data.doctors[index].name);
  expect(screen.queryByText(data.doctors[1 - index].name)).toBeNull();
}

describe("hospital portals with isolated affiliated-provider fixtures", () => {
  it("isolates home-page provider listings and their detail links across hospitals", async () => {
    navigate("/t/fixture-hospital-alpha");
    render(<App />);
    await screen.findByRole("heading", { name: `Dr. ${data.doctors[0].name}` });
    expect(screen.queryByRole("heading", { name: `Dr. ${data.doctors[1].name}` })).toBeNull();
    const alphaLinks = [...document.querySelectorAll<HTMLAnchorElement>('a[href*="/profile/92001"], a[href*="/doctor/92001"]')];
    expect(alphaLinks.length).toBeGreaterThan(0);
    expect(alphaLinks.every(link => link.pathname.startsWith("/t/fixture-hospital-alpha/"))).toBe(true);
    navigate("/t/fixture-hospital-beta");
    await screen.findByRole("heading", { name: `Dr. ${data.doctors[1].name}` });
    expect(screen.queryByRole("heading", { name: `Dr. ${data.doctors[0].name}` })).toBeNull();
    expect(document.querySelector('a[href*="92001"]')).toBeNull();
  });

  it("separates fresh listing caches across A → B → A and the marketplace", async () => {
    // Identical query keys + infinitely fresh data make cache reuse observable,
    // rather than depending on an eventual refetch to hide a brief data leak.
    queryClient.setQueryData(["doctors", null, null], data.doctors);
    navigate("/t/fixture-hospital-alpha/search");
    render(<App />);
    await expectOnlyDoctor(0);
    const alpha = [...cacheProbe.clients].at(-1)!;
    expect(alpha).not.toBe(queryClient);
    navigate("/t/fixture-hospital-beta/search");
    await expectOnlyDoctor(1);
    const beta = [...cacheProbe.clients].at(-1)!;
    expect(beta).not.toBe(alpha);
    navigate("/t/fixture-hospital-alpha/search");
    await expectOnlyDoctor(0);
    expect([...cacheProbe.clients].at(-1)).not.toBe(beta);
    navigate("/search");
    await screen.findByText(data.doctors[0].name);
    await screen.findByText(data.doctors[1].name);
    expect([...cacheProbe.clients].at(-1)).toBe(queryClient);
    const selectors = requests.filter(url => url.pathname === "/api/doctors").map(url => url.searchParams.get("preview_tenant"));
    expect(selectors).toContain("fixture-hospital-alpha");
    expect(selectors).toContain("fixture-hospital-beta");
    expect(queryClient.getQueryData(["doctors", null, null])).toEqual(data.doctors);
  });

  it.each([0, 1])("keeps hospital %i on provider and booking detail links, including a remount at the same URL", async index => {
    const hospital = data.hospitals[index];
    const doctor = data.doctors[index];
    navigate(`/t/${hospital.slug}/search`);
    let view = render(<App />);
    await expectOnlyDoctor(index);
    const beforeListingReload = requests.filter(url => url.pathname === "/api/doctors").length;
    view.unmount();
    view = render(<App />);
    await expectOnlyDoctor(index);
    expect(requests.filter(url => url.pathname === "/api/doctors")).toHaveLength(beforeListingReload + 1);
    const profile = screen.getByRole("link", { name: doctor.name });
    expect(profile.getAttribute("href")).toBe(`/t/${hospital.slug}/profile/${doctor.id}`);
    const booking = screen.getByRole("link", { name: "Book" });
    expect(booking.getAttribute("href")).toBe(`/t/${hospital.slug}/doctor/${doctor.id}`);
    fireEvent.click(profile);
    await screen.findByRole("heading", { name: doctor.name });
    expect(window.location.pathname).toBe(`/t/${hospital.slug}/profile/${doctor.id}`);
    const beforeReload = requests.filter(url => url.pathname === `/api/doctors/${doctor.id}`).length;
    view.unmount();
    // Equivalent fresh application mount at the current deep-link URL.
    view = render(<App />);
    await screen.findByRole("heading", { name: doctor.name });
    expect(requests.filter(url => url.pathname === `/api/doctors/${doctor.id}`)).toHaveLength(beforeReload + 1);
    navigate(`/t/${hospital.slug}/search`);
    await expectOnlyDoctor(index);
    fireEvent.click(screen.getByRole("link", { name: "Book" }));
    await screen.findByText(`Please sign in to book an appointment with ${doctor.name}`);
    expect(window.location.pathname).toBe(`/t/${hospital.slug}/doctor/${doctor.id}`);
    expect(screen.queryByText(data.doctors[1 - index].name)).toBeNull();
    expect(requests.filter(url => url.pathname.startsWith("/api/doctors")).every(url => url.searchParams.get("preview_tenant") === hospital.slug)).toBe(true);
    view.unmount();
  });

  it.each(["profile", "doctor"])("cannot reuse a cached foreign %s detail after a hospital switch or remount", async detailRoute => {
    navigate(`/t/fixture-hospital-alpha/${detailRoute}/92001`);
    const view = render(<App />);
    if (detailRoute === "profile") {
      await screen.findByRole("heading", { name: data.doctors[0].name });
    } else {
      await screen.findByText(`Please sign in to book an appointment with ${data.doctors[0].name}`);
    }
    navigate(`/t/fixture-hospital-beta/${detailRoute}/92001`);
    await screen.findByRole("heading", { name: "Doctor not found" });
    expect(screen.queryByText(data.doctors[0].name)).toBeNull();
    view.unmount();
    render(<App />);
    await screen.findByRole("heading", { name: "Doctor not found" });
    expect(screen.queryByText(data.doctors[0].name)).toBeNull();
  });

  it("does not let a late hospital A response populate hospital B", async () => {
    holdAlphaList = true;
    navigate("/t/fixture-hospital-alpha/search");
    render(<App />);
    await waitFor(() => expect(releaseAlphaList).toBeTypeOf("function"));
    navigate("/t/fixture-hospital-beta/search");
    await expectOnlyDoctor(1);
    await act(async () => { releaseAlphaList!(); });
    await expectOnlyDoctor(1);
    const beta = [...cacheProbe.clients].at(-1)!;
    const cachedDoctors = beta.getQueryCache().getAll().filter(query => query.queryKey[0] === "doctors");
    expect(cachedDoctors).toHaveLength(1);
    expect(cachedDoctors[0].state.data).toEqual([data.doctors[1]]);
  });

  it("prioritizes the portal path over conflicting query selectors and blocks a missing portal", async () => {
    navigate("/t/fixture-hospital-alpha/search?preview_tenant=fixture-hospital-beta");
    render(<App />);
    await expectOnlyDoctor(0);
    expect(requests.every(url => url.searchParams.get("preview_tenant") === "fixture-hospital-alpha")).toBe(true);
    const count = requests.filter(url => url.pathname === "/api/doctors").length;
    navigate("/t/fixture-missing/search");
    await screen.findByRole("heading", { name: "Hospital portal not found" });
    expect(screen.queryByText(data.doctors[0].name)).toBeNull();
    expect(screen.queryByText(data.doctors[1].name)).toBeNull();
    expect(requests.filter(url => url.pathname === "/api/doctors")).toHaveLength(count);
  });
});