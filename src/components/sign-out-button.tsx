"use client";

import { LogOut } from "lucide-react";
import { clearCache } from "@/lib/cache";

/** Submits the surrounding sign-out form, first removing this device's saved copy of the data. */
export function SignOutButton({ label }: { label: string }) {
  return (
    <button
      type="submit"
      onClick={clearCache}
      className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-[0.95rem] text-muted hover:bg-accent-soft"
    >
      <LogOut size={20} />
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
    </button>
  );
}
