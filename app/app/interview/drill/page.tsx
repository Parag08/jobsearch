import type { Metadata } from "next";
import { DrillApp } from "./drill-app";

export const metadata: Metadata = { title: "Daily drill · JobSearch" };

/** The daily speaking drill (docs/DRILL.md). The lesson follows the browser's day, so the client loads it. */
export default function DrillPage() {
  return <DrillApp />;
}
