import type { ReactNode } from "react";
import DashboardLayout from "../dashboard/layout";

/** "New lead" lives in the sidebar, so the form opens inside the same dark app shell as the dashboard. */
export default function IntakeLayout({ children }: { children: ReactNode }) {
  return <DashboardLayout>{children}</DashboardLayout>;
}
