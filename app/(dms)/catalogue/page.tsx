import { connection } from "next/server";
import { PageShell } from "@/components/layout/page-shell";
import { CatalogueTables, type CatAccessory, type CatLabour, type CatPart } from "@/components/catalogue/catalogue-tables";
import { all, parseJson, settingNum } from "@/lib/db";

export const metadata = { title: "Parts & accessories" };

export default function Page() {
  return (
    <PageShell title="Parts & accessories" description="OEM list prices, standard labour times and the accessory catalogue. Quotes are priced from these tables and the fairness check compares against them.">
      <Catalogue />
    </PageShell>
  );
}

async function Catalogue() {
  await connection();
  const onOrder = new Map(
    all<{ part_no: string; qty: number }>(
      "SELECT l.part_no, SUM(l.qty) AS qty FROM po_lines l JOIN purchase_orders p ON p.id = l.po_id WHERE p.status != 'RECEIVED' AND l.part_no IS NOT NULL GROUP BY l.part_no"
    ).map((r) => [r.part_no, r.qty])
  );
  const parts: CatPart[] = all<Omit<CatPart, "onOrder">>(
    `SELECT p.part_no, p.name, p.system, p.brand, p.vehicle_type, p.oem_list_price, p.price, p.aftermarket_price, p.stock, p.reorder_level, p.tax_rate,
            p.labour_code, o.name AS labour_name, o.std_hrs
     FROM parts p LEFT JOIN labour_ops o ON o.code = p.labour_code ORDER BY p.system, p.name`
  ).map((p) => ({ ...p, onOrder: onOrder.get(p.part_no) ?? 0 }));
  const labour = all<CatLabour>("SELECT code, name, system, vehicle_type, std_hrs FROM labour_ops ORDER BY system, name");
  const accessories: CatAccessory[] = all<{ id: string; name: string; category: string; price: number; compatible: string; tags: string; fit_mins: number; tax_rate: number }>(
    "SELECT id, name, category, price, compatible, tags, fit_mins, tax_rate FROM accessories ORDER BY category, price"
  ).map((a) => ({ ...a, compatible: parseJson<string[]>(a.compatible, ["*"]), tags: parseJson<string[]>(a.tags, []) }));

  return <CatalogueTables parts={parts} labour={labour} accessories={accessories} labourRate={settingNum("labour_rate", 400)} gstLabour={settingNum("gst_labour", 18)} />;
}
