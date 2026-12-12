import { eq } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { itemTags, items, tags } from "@/db/schema";
import type { Snapshot } from "./tree";

/**
 * Everything a user owns, in three queries. A personal task list is small, so
 * the tree/co-occurrence views are computed in memory (lib/tree.ts) rather than
 * with bespoke SQL per view.
 */
export const getSnapshot = cache(async function getSnapshot(
  userId: string,
): Promise<Snapshot> {
  // One parallel round trip (the database is far away, so round trips are what cost).
  const [tagRows, itemRows, linkRows] = await Promise.all([
    db
      .select({ id: tags.id, name: tags.name, position: tags.position, parentId: tags.parentId })
      .from(tags)
      .where(eq(tags.userId, userId)),
    db
      .select({
        id: items.id,
        title: items.title,
        notes: items.notes,
        upNextPosition: items.upNextPosition,
        createdAt: items.createdAt,
      })
      .from(items)
      .where(eq(items.userId, userId)),
    db
      .select({
        itemId: itemTags.itemId,
        tagId: itemTags.tagId,
        completedAt: itemTags.completedAt,
        position: itemTags.position,
      })
      .from(itemTags)
      .innerJoin(items, eq(items.id, itemTags.itemId))
      .where(eq(items.userId, userId)),
  ]);
  return { tags: tagRows, items: itemRows, links: linkRows };
});
