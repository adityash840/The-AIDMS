import { Suspense } from "react";
import { notFound } from "next/navigation";
import { after, connection } from "next/server";
import { Wrench } from "lucide-react";
import { ApprovalApp } from "@/components/approve/approval-app";
import { Skeleton } from "@/components/ui/skeleton";
import { get } from "@/lib/db";
import { isLang } from "@/lib/i18n";
import { enrichInspection, needsTranslation } from "@/lib/service/analyse";
import { approvalView } from "@/lib/service/customer-view";

export const metadata = { title: "Your service update" };

/** Customer-facing approval page (mobile-first, in the customer's language). */
export default function ApprovePage({ params, searchParams }: PageProps<"/approve/[token]">) {
  return (
    <Suspense fallback={<ApproveSkeleton />}>
      <Approve params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Approve({ params, searchParams }: Pick<PageProps<"/approve/[token]">, "params" | "searchParams">) {
  const { token } = await params;
  const sp = await searchParams;
  await connection();
  const view = approvalView(token, typeof sp.lang === "string" ? sp.lang : undefined);
  if (!view) notFound();
  // a language the analysis didn't translate into: translate it now for the next load (English meanwhile)
  const vid = get<{ id: string }>("SELECT id FROM service_visits WHERE approval_token = ?", token)?.id;
  if (vid && view.quote && isLang(view.lang) && needsTranslation(vid, view.lang)) {
    const lang = view.lang;
    after(() => enrichInspection(vid, [lang]).catch(() => {}));
  }
  if (!view.quote) {
    return (
      <main lang={view.lang} className="grid min-h-dvh place-items-center bg-muted/40 p-6">
        <div className="max-w-sm rounded-2xl bg-background p-6 text-center shadow-sm">
          <Wrench className="mx-auto size-8 text-primary" />
          <p className="mt-3 font-semibold">{view.visit.brand} {view.visit.model}</p>
          <p className="mt-2 text-sm text-muted-foreground">{view.strings["approve.preparing"]}</p>
        </div>
      </main>
    );
  }
  return <ApprovalApp view={view} />;
}

function ApproveSkeleton() {
  return (
    <main className="min-h-dvh bg-muted/40">
      <div className="h-40 bg-primary/80" />
      <div className="mx-auto -mt-10 max-w-md space-y-4 px-4">
        <Skeleton className="h-72 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    </main>
  );
}
