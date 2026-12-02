import { Send, Star, User } from "lucide-react";
import "./_group.css";

export function Current() {
  return (
    <div className="min-h-screen bg-[#F1F5F9] p-4 font-sans sm:p-6">
      <section className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <User className="h-5 w-5 text-[#D4A853]" />
          <h2 className="text-lg font-bold text-gray-900">Patient Reviews</h2>
          <span className="ml-1 text-sm text-gray-500">(0)</span>
        </div>
        <p className="text-sm text-gray-500">No reviews yet</p>
        <div className="mt-6 border-t border-gray-100 pt-6">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-gray-900">
            <Send className="h-4 w-4 text-[#D4A853]" />
            Write a Review
          </h3>
          <form className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">Your Name *</label>
              <input
                defaultValue="Adam Sleem"
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-2 block text-xs font-medium text-gray-600">Your Rating *</label>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star key={star} className="h-7 w-7 text-gray-300" />
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">Your Comment (optional)</label>
              <textarea
                rows={3}
                placeholder="Share your experience with this doctor..."
                className="w-full resize-none rounded-lg border border-gray-200 px-3 py-2 text-sm"
              />
            </div>
            <button type="button" className="rounded-lg bg-[#0F172A] px-6 py-2.5 text-sm font-semibold text-white">
              Submit Review
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
