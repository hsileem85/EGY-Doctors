import type { Page } from "@playwright/test";
import type { ApiDoctor, MedicalCenterDirectoryEntry } from "../src/lib/api";

export const doctors = [
  {
    id: 901,
    name: "Dr. Salma Hassan",
    nameAr: "د. سلمى حسن",
    specialty: "Cardiology",
    specialtyAr: "قلب",
    location: "Maadi",
    cityName: "Cairo",
    cityNameAr: "القاهرة",
    areaName: "Maadi",
    bio: "Experienced heart specialist.",
    bioAr: "طبيبة قلب ذات خبرة.",
    image: "",
    fee: 400,
    experience: 12,
    rating: 4.8,
    reviews: 24,
    reviewsCount: 24,
    accountStatus: "approved",
    mapUrl: "",
    distance: "",
    clinics: [],
    reviewList: [],
    affiliatedCenter: {
      id: 77,
      name: "Demo Medical Center",
      nameAr: "مركز تجريبي",
      services: [],
    },
  },
  {
    id: 902,
    name: "Dr. Karim Nabil",
    nameAr: "د. كريم نبيل",
    specialty: "Dermatology",
    specialtyAr: "جلدية",
    location: "Heliopolis",
    cityName: "Cairo",
    cityNameAr: "القاهرة",
    areaName: "Heliopolis",
    bio: "Consultant dermatologist.",
    bioAr: "استشاري الأمراض الجلدية.",
    image: "",
    fee: 350,
    experience: 9,
    rating: 4.6,
    reviews: 18,
    reviewsCount: 18,
    accountStatus: "approved",
    mapUrl: "",
    distance: "",
    clinics: [],
    reviewList: [],
    affiliatedCenter: null,
  },
] satisfies ApiDoctor[];

const specialties = [
  { id: 1, name: "Cardiology", nameAr: "قلب", displayOrder: 1 },
  { id: 2, name: "Dermatology", nameAr: "جلدية", displayOrder: 2 },
];

const cities = [{ id: 1, name: "Cairo", nameAr: "القاهرة", displayOrder: 1 }];
const areas = [
  { id: 10, cityId: 1, name: "Maadi", nameAr: "المعادي", displayOrder: 1 },
  { id: 11, cityId: 1, name: "Heliopolis", nameAr: "مصر الجديدة", displayOrder: 2 },
];

const medicalCenters = [
  {
    id: 77,
    name: "Demo Medical Center",
    nameAr: "مركز تجريبي",
    type: "medical_center",
    subType: "HOSPITAL",
    image: null,
    bio: null,
    bioAr: null,
    address: null,
    phone: null,
    lat: null,
    lng: null,
    cityName: "Cairo",
    cityNameAr: "القاهرة",
    specialties: [],
    doctors: [{ id: 901, name: "Dr. Salma Hassan", nameAr: "د. سلمى حسن" }],
    doctorsCount: 1,
    services: [],
  },
] satisfies MedicalCenterDirectoryEntry[];

export async function mockPublicApi(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (_success: PositionCallback, error?: PositionErrorCallback) => {
          error?.({ code: 1, message: "Location is disabled in automated tests" } as GeolocationPositionError);
        },
        watchPosition: () => 0,
        clearWatch: () => undefined,
      },
    });
  });

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (request.method() !== "GET") {
      await route.fulfill({
        status: 501,
        contentType: "application/json",
        body: JSON.stringify({ error: "Write requests are disabled in E2E fixtures" }),
      });
      return;
    }

    let body: unknown;
    switch (url.pathname.replace(/\/$/, "")) {
      case "/api/tenant/context":
        body = { tenant: { isTenant: false, centerId: null, slug: null, branding: null, content: null, contact: null } };
        break;
      case "/api/settings/contact":
        body = {};
        break;
      case "/api/doctors":
        body = doctors;
        break;
      case "/api/specialties":
        body = specialties;
        break;
      case "/api/cities":
        body = cities;
        break;
      case "/api/areas":
        body = url.searchParams.get("cityId") === "1" ? areas : [];
        break;
      case "/api/stats":
        body = { clinicsCount: 12, citiesWithClinics: 1 };
        break;
      case "/api/services":
        body = [];
        break;
      case "/api/medical-centers/directory":
        body = medicalCenters;
        break;
      default:
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({ error: `No E2E fixture for ${url.pathname}` }),
        });
        return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });

  await page.route("https://nominatim.openstreetmap.org/**", (route) => route.abort());
}
