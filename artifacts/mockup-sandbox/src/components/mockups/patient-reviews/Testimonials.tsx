import { ArrowUpRight, BadgeCheck, CalendarDays, Quote, Send, Star, UserRound } from "lucide-react";
import "./_group.css";

export function Testimonials() {
  return (
    <div className="min-h-screen bg-[#F1F5F9] p-4 font-sans sm:p-6">
      <section className="mx-auto max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-gradient-to-br from-[#fffdf7] to-white p-6 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[.16em] text-[#A98436]">
                Care, in their words
              </p>
              <h2 className="text-2xl font-bold tracking-tight text-[#0F172A]">Patient stories</h2>
              <p className="mt-1 max-w-sm text-sm leading-6 text-slate-500">
                Only patients with a completed appointment can share their experience.
              </p>
            </div>
            <div className="rounded-xl border border-amber-100 bg-white px-4 py-3 text-center shadow-sm">
              <div className="flex items-center justify-center gap-1 text-amber-500">
                <Star className="h-4 w-4 fill-current" />
                <span className="text-lg font-bold text-slate-900">5.0</span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">Sample rating</p>
            </div>
          </div>
        </div>

        <div className="space-y-5 p-6 sm:p-7">
          <article className="relative rounded-2xl border border-slate-100 bg-[#FBFCFE] p-5 sm:p-6">
            <Quote className="absolute right-5 top-5 h-8 w-8 rotate-180 text-[#D4A853]/25" />
            <div className="mb-4 flex items-center gap-1 text-amber-500">
              {[1, 2, 3, 4, 5].map((star) => <Star key={star} className="h-4 w-4 fill-current" />)}
              <span className="ml-2 text-xs font-semibold text-slate-600">Excellent care</span>
            </div>
            <blockquote className="max-w-xl pr-8 text-[15px] leading-7 text-slate-700">
              “I felt listened to from the first moment. Everything was explained clearly, and I left feeling reassured.”
            </blockquote>
            <div className="mt-5 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#D4A853]/15 text-sm font-bold text-[#8F6A22]">
                  MH
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Mariam Hassan</p>
                  <p className="text-xs text-slate-500">Patient · September 2026</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-medium text-emerald-700">
                <BadgeCheck className="h-3.5 w-3.5" />
                Completed visit
              </span>
            </div>
          </article>

          <div className="rounded-2xl bg-[#F8FAFC] p-5 sm:p-6">
            <div className="mb-4 flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D4A853]/15 text-[#9A742F]">
                <UserRound className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900">Share your experience</h3>
                <p className="mt-0.5 text-xs leading-5 text-slate-500">
                  This testimonial is linked to a completed appointment and uses your account name.
                </p>
              </div>
            </div>
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-emerald-700 shadow-sm">
                  <CalendarDays className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-emerald-900">Completed appointment</p>
                  <p className="mt-0.5 truncate text-xs text-emerald-800">Dermatology consultation · 14 Sep 2026</p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-emerald-700">
                Eligible
              </span>
            </div>
            <div className="mb-4 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Posting as</p>
                <p className="mt-0.5 text-sm font-semibold text-slate-800">Adam Sleem</p>
              </div>
              <span className="text-xs text-slate-500">Account name</span>
            </div>
            <div className="mb-4 flex items-center gap-3">
              <span className="text-xs font-medium text-slate-600">Your rating</span>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((star) => <Star key={star} className="h-6 w-6 text-slate-300" />)}
              </div>
            </div>
            <textarea
              rows={3}
              placeholder="What stood out about your care?"
              className="w-full resize-none rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm placeholder:text-slate-400"
            />
            <button type="button" className="mt-4 flex items-center gap-2 rounded-xl bg-[#0F172A] px-5 py-3 text-sm font-semibold text-white">
              <Send className="h-4 w-4" /> Publish testimonial <ArrowUpRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
