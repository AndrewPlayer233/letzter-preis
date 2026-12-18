// Emptying the dashboard: chat, jobs, hits, negotiations, questions and the browser picture.
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

export const CLEARED = ["messages", "tasks", "listings", "frames", "negotiations", "questions", "roles"] as const;

export async function clearAll(ctx: MutationCtx, keep?: Id<"messages">) {
  for (const table of CLEARED) {
    for (const row of await ctx.db.query(table).collect()) {
      if (row._id !== keep) await ctx.db.delete(row._id);
    }
  }
}
