import { connection } from "next/server";
import { ArrowLeftRight, Bot, Factory, Inbox, Sparkles, Wrench, Users } from "lucide-react";
import { ProposalCard, type Proposal } from "@/components/agents/proposal-card";
import { RunPanel } from "@/components/agents/run-panel";
import { ApproveAllHigh, TaskDoneButton } from "@/components/agents/small-actions";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { lastRun } from "@/lib/agents/run";
import { all, parseJson } from "@/lib/db";
import { relDays } from "@/lib/format";
import { LANGS, isLang } from "@/lib/i18n";
import { llmConfigured, MODEL } from "@/lib/llm";

export const metadata = { title: "AI agents" };

export default function AgentsPage() {
  return (
    <PageShell
      title="AI agents"
      description="Two agents watch the dealership. Rules find the signals, Claude reviews them like a manager, and nothing happens until you approve."
    >
      <ControlRoom />
    </PageShell>
  );
}

const AGENTS = [
  {
    id: "COORDINATOR" as const,
    name: "Floor coordinator",
    icon: ArrowLeftRight,
    blurb: "Keeps sales and service in sync: PDI before delivery, HSRP fitments, test-ride prep, bay load, lead routing by language.",
  },
  {
    id: "STOCK" as const,
    name: "OEM stock agent",
    icon: Factory,
    blurb: "Drafts orders to Bajaj, TVS, Yamaha and Ola from sales velocity, lead times, festivals and waiting bookings, within your credit line.",
  },
];

async function ControlRoom() {
  await connection();
  const aiOn = llmConfigured();

  const proposals = all<Omit<Proposal, "payload"> & { payload: string }>(
    `SELECT id, agent, type, title, reason, priority, payload, created_at FROM agent_actions WHERE status = 'PROPOSED'
     ORDER BY CASE priority WHEN 'HIGH' THEN 0 WHEN 'MEDIUM' THEN 1 ELSE 2 END, created_at DESC`
  ).map((p) => ({ ...p, payload: parseJson<Proposal["payload"]>(p.payload, {}) }));
  const highCount = proposals.filter((p) => p.priority === "HIGH").length;

  const staff = all<{ id: string; name: string; role: string; bay: string | null; languages: string }>("SELECT id, name, role, bay, languages FROM staff WHERE active = 1");
  const tasks = all<{ id: string; assignee_id: string; title: string; detail: string | null; priority: string; created_by: string; created_at: string }>(
    "SELECT id, assignee_id, title, detail, priority, created_by, created_at FROM tasks WHERE status = 'OPEN' ORDER BY CASE priority WHEN 'HIGH' THEN 0 WHEN 'MEDIUM' THEN 1 ELSE 2 END, created_at DESC"
  );
  const decisions = all<{ title: string; status: string; agent: string; decided_at: string }>(
    "SELECT title, status, agent, decided_at FROM agent_actions WHERE status IN ('EXECUTED','REJECTED') ORDER BY decided_at DESC LIMIT 6"
  );

  const teams = [
    { label: "Sales team", icon: Users, roles: ["SALES", "MANAGER"] },
    { label: "Service team", icon: Wrench, roles: ["SERVICE_ADVISOR", "MECHANIC", "ACCOUNTS"] },
  ];

  return (
    <div className="space-y-8">
      {!aiOn && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
          ANTHROPIC_API_KEY is not set, so agents will run in rule-only mode.
        </p>
      )}

      {/* Agents */}
      <div className="stagger grid gap-4 lg:grid-cols-2">
        {AGENTS.map((a) => {
          const last = lastRun(a.id);
          const steps = last ? parseJson<{ t: string; kind: "info"; text: string }[]>(all<{ steps: string }>("SELECT steps FROM agent_runs WHERE id = ?", last.id)[0]?.steps, []) : [];
          return (
            <Card key={a.id}>
              <CardHeader>
                <div className="flex items-start gap-3">
                  <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <a.icon className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <CardTitle className="flex flex-wrap items-center gap-2">
                      {a.name}
                      <Badge variant="secondary" className="gap-1 font-normal"><Sparkles className="size-3" /> {aiOn ? MODEL : "rules only"}</Badge>
                    </CardTitle>
                    <CardDescription className="mt-1">{a.blurb}</CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {last?.summary && (
                  <div className="rounded-lg bg-muted/60 p-3 text-sm">
                    <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <Bot className="size-3.5" /> Last run · {relDays(last.started_at)} · {new Date(last.started_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}
                    </p>
                    {last.summary}
                  </div>
                )}
                <RunPanel agent={a.id} label={a.name} initialSteps={steps} />
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Approval inbox */}
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Inbox className="size-5" /> Approval inbox
            <Badge variant={proposals.length ? "default" : "secondary"}>{proposals.length}</Badge>
          </h2>
          <ApproveAllHigh count={highCount} />
        </div>
        {proposals.length === 0 ? (
          <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
            Inbox zero. Run an agent to look for new work.
          </div>
        ) : (
          <Tabs defaultValue="all">
            <TabsList>
              <TabsTrigger value="all">All ({proposals.length})</TabsTrigger>
              <TabsTrigger value="COORDINATOR">Sales ↔ service ({proposals.filter((p) => p.agent === "COORDINATOR").length})</TabsTrigger>
              <TabsTrigger value="STOCK">OEM orders ({proposals.filter((p) => p.agent === "STOCK").length})</TabsTrigger>
            </TabsList>
            {(["all", "COORDINATOR", "STOCK"] as const).map((tab) => (
              <TabsContent key={tab} value={tab} className="stagger mt-3 space-y-3">
                {proposals.filter((p) => tab === "all" || p.agent === tab).map((p) => <ProposalCard key={p.id} p={p} />)}
              </TabsContent>
            ))}
          </Tabs>
        )}
      </section>

      {/* Team board */}
      <section>
        <h2 className="mb-1 text-lg font-semibold">Team board</h2>
        <p className="mb-3 text-sm text-muted-foreground">Open tasks per person. 🤖 marks work handed over by an agent.</p>
        <div className="grid gap-4 lg:grid-cols-2">
          {teams.map((team) => (
            <Card key={team.label}>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><team.icon className="size-4" /> {team.label}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {staff.filter((s) => team.roles.includes(s.role)).map((s) => {
                  const mine = tasks.filter((t) => t.assignee_id === s.id);
                  const langs = parseJson<string[]>(s.languages, []).filter(isLang).map((l) => LANGS[l].native).join(" · ");
                  return (
                    <div key={s.id}>
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-sm font-medium">
                          {s.name} <span className="font-normal text-muted-foreground">· {s.role.replace("_", " ").toLowerCase()}{s.bay ? ` · ${s.bay}` : ""}</span>
                        </p>
                        <span className="text-xs text-muted-foreground">{langs}</span>
                      </div>
                      {mine.length === 0 ? (
                        <p className="text-xs text-muted-foreground/70">No open tasks</p>
                      ) : (
                        <ul className="mt-1 space-y-1">
                          {mine.map((t) => (
                            <li key={t.id} className="flex items-start justify-between gap-2 rounded-md bg-muted/50 px-2 py-1.5 text-sm">
                              <span className="min-w-0">
                                {t.created_by.startsWith("agent:") && "🤖 "}
                                {t.title}
                              </span>
                              <TaskDoneButton id={t.id} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {decisions.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-muted-foreground">Recent decisions</h2>
          <ul className="space-y-1 text-sm">
            {decisions.map((d, i) => (
              <li key={i} className="flex items-center gap-2">
                <Badge variant={d.status === "EXECUTED" ? "secondary" : "outline"}>{d.status === "EXECUTED" ? "Approved" : "Dismissed"}</Badge>
                <span className="truncate">{d.title}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
