/** Keep non-booking marketplace pages out of the hospital portal. */
export function hospitalPageUnavailable(path: string, showContactPage: boolean): boolean {
  const normalized = path.replace(/\/+$/, "") || "/";
  return ["/magazine", "/about", "/vet"].includes(normalized)
    || (normalized === "/contact" && !showContactPage);
}

export function telephoneHref(value?: string | null): string | undefined {
  const phone = value?.trim().replace(/[ ()-]/g, "");
  return phone && /^\+?\d{3,30}$/.test(phone) ? `tel:${phone}` : undefined;
}