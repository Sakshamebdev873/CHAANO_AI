import { formatPhone, type LeadRow } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { requireSession } from "@/lib/session";

const STAGE: Record<string, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFYING: "Qualifying",
  HOT_HANDED_OFF: "Hot, with rep",
  VISIT_BOOKED: "Visit booked",
  WARM: "Warm",
  COLD: "Cold",
  JUNK: "Junk",
  OPTOUT: "Opted out",
};

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export async function RecentLeads() {
  await requireSession();

  let leads: LeadRow[];
  try {
    ({ leads } = await serverApi<{ leads: LeadRow[] }>("/api/leads?limit=25"));
  } catch {
    return <p className="mt-8 text-stop">Can&apos;t load leads: the Chhaano API isn&apos;t answering. Check that it&apos;s running.</p>;
  }

  if (leads.length === 0) {
    return <p className="mt-8 text-soft">No leads yet. Upload a list above, or add one lead from the intake form.</p>;
  }

  return (
    <div className="mt-8 overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-left text-[15px]">
        <thead className="text-sm text-soft">
          <tr className="border-b border-line">
            <th className="py-3 pr-4 font-medium">Name</th>
            <th className="py-3 pr-4 font-medium">Mobile</th>
            <th className="py-3 pr-4 font-medium">Came from</th>
            <th className="py-3 pr-4 text-right font-medium">Enquiries</th>
            <th className="py-3 pr-4 font-medium">Stage</th>
            <th className="py-3 font-medium">Added</th>
          </tr>
        </thead>
        <tbody>
          {leads.map((lead) => (
            <tr key={lead.id} className="border-b border-line">
              <td className="py-3 pr-4">{lead.firstName ?? <span className="text-faint">No name</span>}</td>
              <td className="py-3 pr-4 font-mono whitespace-nowrap">{formatPhone(lead.phone)}</td>
              <td className="py-3 pr-4 text-soft">{lead.sources.join(", ")}</td>
              <td className="py-3 pr-4 text-right tabular-nums">{lead.enquiryCount}</td>
              <td className={`py-3 pr-4 ${lead.stage === "JUNK" ? "text-stop" : ""}`}>{STAGE[lead.stage] ?? lead.stage}</td>
              <td className="py-3 whitespace-nowrap text-soft">{when.format(new Date(lead.createdAt))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
