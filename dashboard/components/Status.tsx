"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/** One line in the header: what the agent is doing right now. */
export function Status() {
  const task = useQuery(api.dashboard.current);
  if (!task || !task.phase || task.status === "done") {
    return <span className="text-sm text-muted">searches, checks and negotiates for you on willhaben</span>;
  }
  const waiting = task.status === "queued";
  const failed = task.status === "failed";
  return (
    <span className={`flex items-center gap-2 text-sm font-semibold ${failed ? "text-rose-600" : waiting ? "text-amber-600" : "text-brand"}`}>
      {!failed && <span className={`h-2 w-2 rounded-full ${waiting ? "bg-amber-500" : "animate-pulse bg-brand"}`} />}
      {task.product}: {task.phase}
      {!failed && " …"}
    </span>
  );
}
