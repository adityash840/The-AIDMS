export const metadata = { title: "Your service update" };

// Customer-facing approval page (mobile-first). Built during the hackathon.
export default function ApprovePage() {
  return (
    <main className="mx-auto min-h-dvh max-w-md bg-muted/30 p-4">
      <div className="rounded-2xl border bg-background p-6 text-center">
        <p className="text-sm font-medium">Rideline Motors · Service update</p>
        <p className="mt-2 text-sm text-muted-foreground">3D bike, ranked repairs, transparent quote and dispute flow go here.</p>
      </div>
    </main>
  );
}
