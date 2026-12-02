import { describe, expect, it } from "vitest";
import { hospitalPageUnavailable, telephoneHref } from "./hospitalPortal";

describe("hospital page policy", () => {
  it.each(["/magazine", "/magazine/", "/about", "/vet"])("hides marketplace page %s even when Contact Us is enabled", path => {
    expect(hospitalPageUnavailable(path, true)).toBe(true);
  });
  it("allows Contact Us only when configured", () => {
    expect(hospitalPageUnavailable("/contact", false)).toBe(true);
    expect(hospitalPageUnavailable("/contact", true)).toBe(false);
  });
  it.each(["/", "///", "/search", "/doctor/15", "/auth", "/privacy", "/patient/dashboard"])("keeps hospital home, booking and account page %s", path => {
    expect(hospitalPageUnavailable(path, false)).toBe(false);
  });
});

describe("clickable hospital hotline", () => {
  it("supports short codes and formatted international numbers", () => {
    expect(telephoneHref("15992")).toBe("tel:15992");
    expect(telephoneHref("+20 (2) 1234-5678")).toBe("tel:+20212345678");
  });
  it.each([null, undefined, "", " ", "abc", "javascript:alert(1)", "1()", "12+345"])("does not create a phone link for %s", value => {
    expect(telephoneHref(value)).toBeUndefined();
  });
});