"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import * as api from "@/app/actions";
import { cleanName, sameName } from "@/lib/names";
import { readCache, writeCache } from "@/lib/cache";
import * as ops from "@/lib/ops";
import type { Snapshot } from "@/lib/tree";

type Result = { error?: string; id?: string };
type ServerResult = { error?: string; resync?: boolean } | void;

type Store = {
  snap: Snapshot;
  /** Saves still in flight. */
  pending: number;
  /** Fetching the latest from the server: what is on screen may change. */
  refreshing: boolean;
  /** A message when a save failed and the app reloaded from the server. */
  notice: string | null;
  addTag(name: string): Result;
  renameTag(id: string, name: string): Result;
  /** Nest a list under a top-level parent, or (null) back to the top level. */
  setParent(id: string, parentId: string | null): Result;
  deleteTag(id: string): void;
  /** Copies the list's incomplete items into a new list; returns the new list's id. */
  duplicateList(id: string): Result;
  reorderTags(orderedIds: string[]): void;
  addItem(title: string, tagNames: string[]): Result;
  updateItem(id: string, v: { title: string; notes: string; tagNames: string[] }): Result;
  deleteItem(id: string): void;
  removeItemFromTags(id: string, tagIds: string[]): void;
  reorderItems(tagId: string, orderedItemIds: string[]): void;
  /** Drop-to-tag. Returns false (and does nothing) when the item already has the tag. */
  addTagToItem(itemId: string, tagId: string): boolean;
  /** A short neutral confirmation message. */
  toast: string | null;
  flash(message: string): void;
  /** Up Next. `addToUpNext` returns false (and does nothing) when the task is already there. */
  addToUpNext(itemId: string): boolean;
  removeFromUpNext(itemId: string): void;
  reorderUpNext(orderedItemIds: string[]): void;
  completeItem(id: string, tagIds: string[]): void;
  restoreCompletion(itemId: string, tagId: string): void;
};

const Ctx = createContext<Store | null>(null);

export function useData() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useData must be used inside DataProvider");
  return v;
}

function newId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Holds the user's whole dataset on the client. Everything the UI shows is
 * derived from it, so navigation and edits are instant: changes are applied
 * to local state first, then saved in the background, strictly in order.
 * If a save fails, the app reloads from the server and says so.
 */
const EMPTY: Snapshot = { tags: [], items: [], links: [] };

export function DataProvider({ userId, children }: { userId: string; children: ReactNode }) {
  // null until a saved copy on this device or the server has answered.
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const ref = useRef(EMPTY); // always-current copy for synchronous reads
  const touched = useRef(0); // counts local changes, so a stale server answer is never applied over them
  const cacheTimer = useRef<number | undefined>(undefined);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const inflight = useRef(0);
  const dirty = useRef(false);
  const lastSync = useRef(Date.now());

  const commit = useCallback(
    (next: Snapshot) => {
      ref.current = next;
      setSnap(next);
      // Keep this device's copy current (batched, so a burst of changes writes once).
      window.clearTimeout(cacheTimer.current);
      cacheTimer.current = window.setTimeout(() => writeCache(userId, ref.current), 400);
    },
    [userId],
  );

  const resync = useCallback(async () => {
    const mark = touched.current;
    setRefreshing(true);
    try {
      const fresh = await api.loadSnapshot();
      lastSync.current = Date.now();
      setFailed(false);
      if (inflight.current === 0 && touched.current === mark) commit(fresh);
      else if (inflight.current > 0) dirty.current = true; // saves running: reload again after them
      else {
        // Changed locally while this answer was on its way (already saved): ask again.
        setRefreshing(false);
        return resync();
      }
    } catch {
      // Offline or the server failed: keep what we have (and say so if there is nothing to show).
      if (ref.current === EMPTY) setFailed(true);
    }
    setRefreshing(false);
  }, [commit]);

  // Open from this device's saved copy at once, then refresh from the server.
  useEffect(() => {
    const saved = readCache(userId);
    if (saved) commit(saved);
    void resync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  /** Queue a server call; calls run one at a time, in the order made. */
  const save = useCallback(
    (call: () => Promise<ServerResult>) => {
      touched.current++;
      inflight.current++;
      setPending((p) => p + 1);
      chain.current = chain.current.then(async () => {
        try {
          const res = await call();
          if (res && (res.error || res.resync)) {
            dirty.current = true;
            if (res.error) setNotice(res.error);
          }
        } catch {
          dirty.current = true;
          setNotice("Couldn’t save your last change. Reloaded from the server.");
        } finally {
          inflight.current--;
          setPending((p) => p - 1);
          if (inflight.current === 0 && dirty.current) {
            dirty.current = false;
            await resync();
          }
        }
      });
    },
    [resync],
  );

  // Pick up changes made on another device when this one is used again.
  useEffect(() => {
    const onWake = () => {
      if (
        document.visibilityState === "visible" &&
        inflight.current === 0 &&
        Date.now() - lastSync.current > 10_000
      )
        void resync();
    };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    return () => {
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
    };
  }, [resync]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const store = useMemo<Store>(() => {
    const dup = (name: string, exceptId?: string) =>
      ref.current.tags.some((t) => t.id !== exceptId && sameName(t.name, name));

    return {
      snap: snap ?? EMPTY,
      pending,
      refreshing,
      notice,

      addTag(name) {
        const clean = cleanName(name);
        if (!clean) return { error: "Name is required" };
        if (dup(clean)) return { error: `“${clean}” already exists` };
        const id = newId();
        commit(ops.addTag(ref.current, { id, name: clean }));
        save(() => api.createTag(id, clean));
        return { id };
      },

      renameTag(id, name) {
        const clean = cleanName(name);
        if (!clean) return { error: "Name is required" };
        if (dup(clean, id)) return { error: `“${clean}” already exists` };
        commit(ops.renameTag(ref.current, id, clean));
        save(() => api.renameTag(id, clean));
        return {};
      },

      setParent(id, parentId) {
        const error = ops.nestError(ref.current, id, parentId);
        if (error) return { error };
        commit(ops.setParent(ref.current, id, parentId));
        save(() => api.setParent(id, parentId));
        return {};
      },

      deleteTag(id) {
        commit(ops.deleteTag(ref.current, id));
        save(() => api.deleteTag(id));
      },

      duplicateList(id) {
        if (!ref.current.tags.some((t) => t.id === id)) return { error: "List not found" };
        const newTagId = newId();
        const itemIds: Record<string, string> = {};
        const next = ops.duplicateList(ref.current, {
          tagId: id,
          newTagId,
          idFor: (src) => (itemIds[src] = newId()),
          now: new Date(),
        });
        const name = next.tags.find((t) => t.id === newTagId)!.name;
        commit(next);
        save(() => api.duplicateList(id, newTagId, itemIds, name));
        return { id: newTagId };
      },

      reorderTags(orderedIds) {
        commit(ops.reorderTags(ref.current, orderedIds));
        save(() => api.reorderTags(orderedIds));
      },

      addItem(title, tagNames) {
        const t = title.trim();
        if (!t) return { error: "Title is required" };
        const refs = ops.resolveRefs(ref.current, tagNames, newId);
        if (!refs.length) return { error: "Add at least one list" };
        const id = newId();
        commit(ops.addItem(ref.current, { id, title: t, refs, now: new Date() }));
        save(() => api.createItem({ id, title: t, tags: refs }));
        return { id };
      },

      updateItem(id, v) {
        const title = v.title.trim();
        if (!title) return { error: "Title is required" };
        const refs = ops.resolveRefs(ref.current, v.tagNames, newId);
        if (!refs.length) return { error: "An item needs at least one list" };
        commit(ops.updateItem(ref.current, { id, title, notes: v.notes, refs }));
        save(() => api.updateItem(id, { title, notes: v.notes, tags: refs }));
        return {};
      },

      deleteItem(id) {
        commit(ops.deleteItem(ref.current, id));
        save(() => api.deleteItem(id));
      },

      reorderItems(tagId, orderedItemIds) {
        commit(ops.reorderItems(ref.current, tagId, orderedItemIds));
        save(() => api.reorderItems(tagId, orderedItemIds));
      },

      addTagToItem(itemId, tagId) {
        if (ops.hasActiveTag(ref.current, itemId, tagId)) return false;
        commit(ops.addTagToItem(ref.current, itemId, tagId));
        save(() => api.addItemTag(itemId, tagId));
        return true;
      },

      toast,
      flash(message) {
        setToast(message);
      },

      removeItemFromTags(id, tagIds) {
        if (!tagIds.length) return;
        commit(ops.removeItemFromTags(ref.current, id, tagIds));
        save(() => api.removeItemFromTags(id, tagIds));
      },

      addToUpNext(itemId) {
        if (ops.inUpNext(ref.current, itemId) || !ref.current.items.some((i) => i.id === itemId)) return false;
        commit(ops.addToUpNext(ref.current, itemId));
        save(() => api.addToUpNext(itemId));
        return true;
      },

      removeFromUpNext(itemId) {
        if (!ops.inUpNext(ref.current, itemId)) return;
        commit(ops.removeFromUpNext(ref.current, itemId));
        save(() => api.removeFromUpNext(itemId));
      },

      reorderUpNext(orderedItemIds) {
        commit(ops.reorderUpNext(ref.current, orderedItemIds));
        save(() => api.reorderUpNext(orderedItemIds));
      },

      completeItem(id, tagIds) {
        if (!tagIds.length) return;
        commit(ops.completeItem(ref.current, id, tagIds, new Date()));
        save(() => api.completeItem(id, tagIds));
      },

      restoreCompletion(itemId, tagId) {
        commit(ops.restoreCompletion(ref.current, itemId, tagId));
        save(() => api.restoreCompletion(itemId, tagId));
      },
    };
  }, [snap, pending, refreshing, notice, toast, commit, save]);

  // Nothing saved here and the server hasn't answered yet (the very first open).
  if (!snap)
    return (
      <div className="grid min-h-dvh place-items-center px-6 text-center">
        <div>
          <p className="text-xl font-semibold tracking-tight">
            Tag<span className="text-accent">Auto</span>List
          </p>
          <p className="mt-2 text-sm text-muted">
            {failed ? "Couldn’t reach the server." : "Loading your lists…"}
          </p>
          {failed && (
            <button
              type="button"
              onClick={() => void resync()}
              className="mt-4 rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-accent-soft"
            >
              Try again
            </button>
          )}
        </div>
      </div>
    );

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}
