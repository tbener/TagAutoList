import { readFileSync } from "node:fs";
import path from "node:path";
import { signOut } from "@/auth";
import { AppRoot } from "@/components/app-root";
import { SignOutButton } from "@/components/sign-out-button";
import { parseChangelog } from "@/lib/changelog";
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
 * Only checks who is signed in (no database), so the app shell is on screen at
 * once. The client opens from this device's saved copy of the data and refreshes
 * from the server in the background (components/store.tsx).
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  void children;
  const user = await requireUser();

  return (
    <AppRoot
      userId={user.id}
      releases={loadReleases()}
      footer={
        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/signin" });
          }}
        >
          <SignOutButton label={`Sign out · ${user.name ?? user.email}`} />
        </form>
      }
    />
  );
}
