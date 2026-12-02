import { Mail, PhoneCall, MapPin, Globe } from "lucide-react";
import { Layout } from "@/components/layout/Layout";
import { useTenant } from "@/context/TenantContext";
import { useLanguage } from "@/context/LanguageContext";
import { telephoneHref } from "@/lib/hospitalPortal";

/** Hospital contacts never fall back to the marketplace's support addresses. */
export default function HospitalContact() {
  const tenant = useTenant();
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const contact = tenant?.contact;
  const phone = tenant?.portal?.hotline || contact?.phone;
  const phoneLink = telephoneHref(phone);
  const website = contact?.website && /^https?:\/\//i.test(contact.website) ? contact.website : undefined;
  const details = [
    { icon: PhoneCall, label: ar ? "الهاتف" : "Phone", value: phone, href: phoneLink },
    { icon: Mail, label: ar ? "البريد الإلكتروني" : "Email", value: contact?.email, href: contact?.email ? `mailto:${contact.email}` : undefined },
    { icon: MapPin, label: ar ? "العنوان" : "Address", value: contact?.address },
    { icon: Globe, label: ar ? "الموقع الإلكتروني" : "Website", value: website, href: website },
  ].filter(item => item.value);
  const name = ar ? (tenant?.branding?.nameAr || tenant?.branding?.name) : tenant?.branding?.name;
  return (
    <Layout>
      <section className="mx-auto max-w-5xl px-4 py-10" dir={ar ? "rtl" : "ltr"}>
        <h1 className="text-2xl font-bold text-foreground">{ar ? "تواصل معنا" : "Contact Us"}</h1>
        <p className="mt-2 text-muted-foreground">{name}</p>
        {details.length ? (
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {details.map(({ icon: Icon, label, value, href }) => (
              <div key={label} className="rounded-xl border border-border bg-card p-6 text-card-foreground">
                <Icon className="mb-3 h-5 w-5 text-primary" />
                <h2 className="text-sm text-muted-foreground">{label}</h2>
                {href ? <a className="mt-2 inline-block font-semibold break-all underline underline-offset-4" href={href}
                  {...(href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{value}</a>
                  : <p className="mt-2 font-semibold whitespace-pre-line">{value}</p>}
              </div>
            ))}
          </div>
        ) : <p className="mt-8 text-muted-foreground">{ar ? "لم تُضف بيانات الاتصال بالمستشفى بعد." : "The hospital has not added contact details yet."}</p>}
      </section>
    </Layout>
  );
}