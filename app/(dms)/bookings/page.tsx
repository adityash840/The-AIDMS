import Link from "next/link";
import { connection } from "next/server";
import { ExternalLink } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { all } from "@/lib/db";
import { date } from "@/lib/format";
import { LANGS, isLang, t } from "@/lib/i18n";

export const metadata = { title: "Bookings" };

export default function BookingsPage() {
  return (
    <PageShell title="Bookings" description="Every sale from booking to HSRP fitment. Customers follow the same journey on their phone, in their language.">
      <Bookings />
    </PageShell>
  );
}

type Row = {
  id: string; token: string; customer: string; language: string; brand: string; model: string; color: string; status: string;
  expected_delivery: string | null; salesperson: string | null; done: number; total: number; next_key: string | null; hsrp_left: number;
};

async function Bookings() {
  await connection();
  const rows = all<Row>(
    `SELECT b.id, b.token, c.name AS customer, c.language, b.brand, b.model, b.color, b.status, b.expected_delivery, s.name AS salesperson,
       (SELECT COUNT(*) FROM booking_milestones m WHERE m.booking_id = b.id AND m.status = 'DONE' AND m.key NOT LIKE 'HSRP%') AS done,
       (SELECT COUNT(*) FROM booking_milestones m WHERE m.booking_id = b.id AND m.status != 'SKIPPED' AND m.key NOT LIKE 'HSRP%') AS total,
       (SELECT m.key FROM booking_milestones m WHERE m.booking_id = b.id AND m.status IN ('IN_PROGRESS','PENDING','BLOCKED') ORDER BY m.status = 'IN_PROGRESS' DESC, m.seq LIMIT 1) AS next_key,
       (SELECT COUNT(*) FROM booking_milestones m WHERE m.booking_id = b.id AND m.key LIKE 'HSRP%' AND m.status != 'DONE') AS hsrp_left
     FROM bookings b JOIN customers c ON c.id = b.customer_id LEFT JOIN staff s ON s.id = b.salesperson_id
     ORDER BY b.created_at DESC`
  );

  return (
    <Card className="p-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Customer</TableHead>
            <TableHead>Bike</TableHead>
            <TableHead>Progress</TableHead>
            <TableHead>Next step</TableHead>
            <TableHead>HSRP</TableHead>
            <TableHead>Delivery</TableHead>
            <TableHead className="text-right">Tracker</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const pct = Math.round((r.done / Math.max(r.total, 1)) * 100);
            return (
              <TableRow key={r.id}>
                <TableCell>
                  <p className="font-medium">{r.customer}</p>
                  <p className="text-xs text-muted-foreground">{isLang(r.language) ? LANGS[r.language].native : r.language} · {r.salesperson ?? "Unassigned"}</p>
                </TableCell>
                <TableCell>{r.brand} {r.model}<p className="text-xs text-muted-foreground">{r.color}</p></TableCell>
                <TableCell className="w-40">
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
                  <p className="mt-1 text-xs text-muted-foreground">{r.done}/{r.total} steps</p>
                </TableCell>
                <TableCell className="text-sm">{r.status === "DELIVERED" && r.hsrp_left === 0 ? "Complete" : r.next_key ? t("en", `milestone.${r.next_key}`) : "—"}</TableCell>
                <TableCell>{r.hsrp_left === 0 ? <Badge variant="secondary">Fitted</Badge> : <Badge variant="outline">{3 - r.hsrp_left}/3</Badge>}</TableCell>
                <TableCell className="text-sm">{r.status === "DELIVERED" ? <Badge>Delivered</Badge> : r.expected_delivery ? date(r.expected_delivery) : "—"}</TableCell>
                <TableCell className="text-right">
                  <Link href={`/track/${r.token}`} target="_blank" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                    Open <ExternalLink className="size-3.5" />
                  </Link>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
