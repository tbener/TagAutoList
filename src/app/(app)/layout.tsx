import { readFileSync } from "node:fs";
import path from "node:path";
import { LogOut } from "lucide-react";
import { Suspense } from "react";
import { signOut } from "@/auth";
import { AppRoot } from "@/components/app-root";
import { parseChangelog } from "@/lib/changelog";
import { getSnapshot } from "@/lib/data";
import { requireUser } from "@/lib/session";

/** CHANGELOG.md is read on the server and handed to the client; there is no runtime fetch. */
function loadReleases() {
  try {
    return parseChangelog(readFileSync(path.join(process.cwd(), "CHANGELOG.md"), "utf8"));
  } catch {
    return [];
  }
}

/**
 * Loads everything the user owns once and hands it to the client, which then
 * runs the whole app from memory. The pages below only exist so URLs resolve;
 * the client picks the view (see components/app-root.tsx).
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  void children;
  // The shell paints at once; the data (which may wait on a sleeping database) streams in.
  return (
    <Suspense fallback={<Waking />}>
      <Loaded />
    </Suspense>
  );
}

function Waking() {
  return (
    <div className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <p className="text-xl font-semibold tracking-tight">
          Tag<span className="text-accent">Auto</span>List
        </p>
        <p className="mt-2 text-sm text-muted">Loading your lists…</p>
      </div>
    </div>
  );
}

async function Loaded() {
  const user = await requireUser();
  const snap = await getSnapshot(user.id);

  return (
    <AppRoot
      initial={snap}
      releases={loadReleases()}
      footer={
        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/signin" });
          }}
        >
          <button
            type="submit"
            className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-[0.95rem] text-muted hover:bg-accent-soft"
          >
            <LogOut size={20} />
            <span className="min-w-0 flex-1 truncate text-left">
              Sign out · {user.name ?? user.email}
            </span>
          </button>
        </form>
      }
    />
  );
}
