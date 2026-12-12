import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AlertTriangle, Bike, Check, MessageCircle, Phone } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { all, get, setting } from "@/lib/db";
import { LANGS, isLang, languagesForState, localDate, t, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export const metadata = { title: "Track your booking" };

/**
 * Customer-facing purchase tracker: booking → delivery, plus the HSRP plate as an
 * add-on after delivery. Mobile-first; language follows the dealer's region and the
 * customer's preference (?lang= overrides).
 */
export default function TrackPage({ params, searchParams }: PageProps<"/track/[token]">) {
  return (
    <Suspense fallback={<TrackerSkeleton />}>
      <Tracker params={params} searchParams={searchParams} />
    </Suspense>
  );
}

type Booking = {
  id: string; token: string; brand: string; model: string; variant: string | null; color: string; status: string;
  expected_delivery: string | null; reg_no: string | null; customer: string; language: string; sp_name: string | null; sp_phone: string | null;
};
type Milestone = { key: string; status: string; owner_role: string | null; eta: string | null; done_at: string | null; note: string | null };

const HSRP = ["HSRP_ORDERED", "HSRP_RECEIVED", "HSRP_FITTED"];

async function Tracker({ params, searchParams }: Pick<PageProps<"/track/[token]">, "params" | "searchParams">) {
  const { token } = await params;
  const sp = await searchParams;
  await connection();

  const b = get<Booking>(
    `SELECT b.id, b.token, b.brand, b.model, b.variant, b.color, b.status, b.expected_delivery, b.reg_no,
            c.name AS customer, c.language, s.name AS sp_name, s.phone AS sp_phone
     FROM bookings b JOIN customers c ON c.id = b.customer_id LEFT JOIN staff s ON s.id = b.salesperson_id
     WHERE b.token = ?`,
    token
  );
  if (!b) notFound();

  const offered = languagesForState(setting("dealer_state"));
  const fromQuery = typeof sp.lang === "string" ? sp.lang : undefined;
  const lang: Lang = isLang(fromQuery) && offered.includes(fromQuery) ? fromQuery : isLang(b.language) ? b.language : offered[0];
  const dealer = setting("dealer_name") ?? "Dealer";

  const ms = all<Milestone>("SELECT key, status, owner_role, eta, done_at, note FROM booking_milestones WHERE booking_id = ? ORDER BY seq", b.id);
  const main = ms.filter((m) => !HSRP.includes(m.key) && m.status !== "SKIPPED");
  const hsrp = ms.filter((m) => HSRP.includes(m.key));
  const done = main.filter((m) => m.status === "DONE").length;
  const pct = Math.round((done / Math.max(main.length, 1)) * 100);
  const is = (k: string) => ms.find((m) => m.key === k)?.status === "DONE";
  const phase = is("DELIVERED") ? "DELIVERED" : is("PDI_DONE") ? "READY" : done > 1 ? "PREPARING" : "BOOKED";
  const firstName = b.customer.split(" ")[0];

  return (
    <main lang={lang} className="hud-canvas min-h-dvh pb-10">
      {/* Hero */}
      <div className="hero-gradient px-4 pb-20 pt-5 text-foreground">
        <div className="mx-auto flex max-w-md items-center justify-between">
          <span className="text-sm font-medium opacity-90">{dealer}</span>
          <nav aria-label={t(lang, "common.language")} className="flex gap-1 rounded-full bg-white/15 p-1">
            {offered.map((l) => (
              <Link
                key={l}
                href={`?lang=${l}`}
                replace
                className={cn("rounded-full px-2.5 py-1 text-xs font-medium transition", l === lang ? "bg-cyan text-primary-foreground shadow-[0_0_14px_-2px_var(--cyan)]" : "text-foreground/80 hover:bg-white/10")}
              >
                {LANGS[l].native}
              </Link>
            ))}
          </nav>
        </div>
        <div className="mx-auto mt-6 max-w-md">
          <p className="text-sm opacity-80">{t(lang, "track.title")} · {firstName}</p>
          <h1 className="mt-1 text-3xl leading-tight">{t(lang, `track.headline.${phase}`)}</h1>
        </div>
      </div>

      <div className="stagger mx-auto -mt-14 max-w-md space-y-4 px-4">
        {/* Bike + progress */}
        <section className="rounded-2xl bg-background p-5 shadow-sm ring-1 ring-foreground/5">
          <div className="flex items-center gap-4">
            <div className="grid size-14 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Bike className="size-7" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-semibold">{b.brand} {b.model}</p>
              <p className="truncate text-sm text-muted-foreground">{[b.variant, b.color].filter(Boolean).join(" · ")}</p>
            </div>
          </div>
          <div className="mt-5">
            <div className="mb-1.5 flex justify-between text-xs text-muted-foreground">
              <span>{t(lang, "track.progress", { done, total: main.length })}</span>
              <span className="font-medium text-foreground">{pct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-gradient-to-r from-primary to-emerald-500 transition-all" style={{ width: `${pct}%` }} />
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg bg-muted/60 p-3">
              <dt className="text-xs text-muted-foreground">{phase === "DELIVERED" ? t(lang, "track.delivered") : t(lang, "track.expectedDelivery")}</dt>
              <dd className="mt-0.5 font-medium">
                {(() => {
                  const d = phase === "DELIVERED" ? ms.find((m) => m.key === "DELIVERED")?.done_at : b.expected_delivery;
                  return d ? localDate(d, lang) : "—";
                })()}
              </dd>
            </div>
            <div className="rounded-lg bg-muted/60 p-3">
              <dt className="text-xs text-muted-foreground">{t(lang, "track.regNo")}</dt>
              <dd className="mt-0.5 font-mono font-medium">{b.reg_no ?? "—"}</dd>
            </div>
          </dl>
        </section>

        {/* Main journey */}
        <section className="rounded-2xl bg-background p-5 shadow-sm ring-1 ring-foreground/5">
          <ol className="relative">
            {main.map((m, i) => (
              <Step key={m.key} m={m} lang={lang} last={i === main.length - 1} />
            ))}
          </ol>
        </section>

        {/* HSRP add-on */}
        {hsrp.length > 0 && (
          <section className="rounded-2xl bg-background p-5 shadow-sm ring-1 ring-foreground/5">
            <div className="mb-1 flex items-center gap-2">
              <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wider text-amber-700 dark:text-amber-400">IND</span>
              <h2 className="font-semibold">{t(lang, "track.addonTitle")}</h2>
            </div>
            <p className="mb-4 text-sm text-muted-foreground">{t(lang, "track.addonHint")}</p>
            <ol className="relative">
              {hsrp.map((m, i) => (
                <Step key={m.key} m={m} lang={lang} last={i === hsrp.length - 1} />
              ))}
            </ol>
          </section>
        )}

        {/* Advisor */}
        {b.sp_name && (
          <section className="flex items-center justify-between gap-3 rounded-2xl bg-background p-4 shadow-sm ring-1 ring-foreground/5">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">{t(lang, "track.yourAdvisor")}</p>
              <p className="truncate font-medium">{b.sp_name}</p>
            </div>
            <div className="flex gap-2">
              <a href={`tel:+91${b.sp_phone}`} className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium hover:bg-muted">
                <Phone className="size-4" /> {t(lang, "common.call")}
              </a>
              <a href={`https://wa.me/91${b.sp_phone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700">
                <MessageCircle className="size-4" /> {t(lang, "common.whatsapp")}
              </a>
            </div>
          </section>
        )}

        <p className="pt-2 text-center text-xs text-muted-foreground">{t(lang, "common.disclaimer")}</p>
      </div>
    </main>
  );
}

function Step({ m, lang, last }: { m: Milestone; lang: Lang; last: boolean }) {
  const state = m.status as "DONE" | "IN_PROGRESS" | "PENDING" | "BLOCKED";
  const when =
    state === "DONE" && m.done_at ? `${t(lang, "track.doneOn")} · ${localDate(m.done_at, lang)}`
    : m.eta ? `${t(lang, "track.eta")} · ${localDate(m.eta, lang)}`
    : null;
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {!last && <span className={cn("absolute left-[11px] top-7 h-[calc(100%-1.5rem)] w-0.5", state === "DONE" ? "bg-emerald-500" : "bg-border")} aria-hidden />}
      <span
        className={cn(
          "relative z-10 mt-0.5 grid size-6 shrink-0 place-items-center rounded-full",
          state === "DONE" && "bg-emerald-500 text-white",
          state === "IN_PROGRESS" && "bg-primary text-primary-foreground ring-4 ring-primary/20",
          state === "PENDING" && "border-2 border-border bg-background",
          state === "BLOCKED" && "bg-red-500 text-white"
        )}
      >
        {state === "DONE" && <Check className="size-3.5" strokeWidth={3} />}
        {state === "IN_PROGRESS" && <span className="size-2 animate-ping rounded-full bg-primary-foreground" />}
        {state === "BLOCKED" && <AlertTriangle className="size-3.5" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2">
          <p className={cn("text-sm font-medium", state === "PENDING" && "text-muted-foreground")}>{t(lang, `milestone.${m.key}`)}</p>
          {state === "IN_PROGRESS" && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">{t(lang, "track.inProgress")}</span>}
          {state === "BLOCKED" && <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-600">{t(lang, "track.blocked")}</span>}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {[when, m.owner_role ? `${t(lang, "track.handledBy")}: ${t(lang, `owner.${m.owner_role}`)}` : null].filter(Boolean).join(" · ")}
        </p>
        {m.note && <p className="mt-1 text-xs text-muted-foreground/80">{m.note}</p>}
      </div>
    </li>
  );
}

function TrackerSkeleton() {
  return (
    <main className="min-h-dvh bg-muted/40">
      <div className="h-44 bg-primary/80" />
      <div className="mx-auto -mt-14 max-w-md space-y-4 px-4">
        <Skeleton className="h-48 rounded-2xl" />
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    </main>
  );
}
