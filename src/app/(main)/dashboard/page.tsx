"use client";

import { useEffect, useState } from "react";
import { Project } from "@/types";
import PageShell from "@/components/ui/PageShell";
import UsageWidget from "@/components/ui/UsageWidget";
import EraseDialog from "@/components/dashboard/EraseDialog";
import Bookshelf, { type ShelfBook, type ShelfFilter } from "@/components/dashboard/Bookshelf";
import Wordmark from "@/components/dashboard/Wordmark";
import { useAuth } from "@/hooks/useAuth";

// ── Rotating quotes ────────────────────────────────────────────────────────
// Bible verses are word for word from the New Living Translation (excerpts end at a
// clause). Keep them exact, and keep the credit line Tyndale asks for with them.
const NLT_CREDIT =
  "Scripture quotations are taken from the Holy Bible, New Living Translation, copyright © 1996, 2004, 2015 by Tyndale House Ministries. Used by permission. All rights reserved.";
const WORKSPACE_QUOTES: { text: string; author: string; nlt?: boolean }[] = [
  { text: "Work willingly at whatever you do, as though you were working for the Lord rather than for people.", author: "Colossians 3:23", nlt: true },
  { text: "Commit your actions to the Lord, and your plans will succeed.", author: "Proverbs 16:3", nlt: true },
  { text: "Then the Lord said to me, ‘Write my answer plainly on tablets, so that a runner can carry the correct message to others.’", author: "Habakkuk 2:2", nlt: true },
  { text: "Do not despise these small beginnings, for the Lord rejoices to see the work begin.", author: "Zechariah 4:10", nlt: true },
  { text: "For my words are wise, and my thoughts are filled with insight.", author: "Psalm 49:3", nlt: true },
  { text: "Start writing, no matter what. The water does not flow until the faucet is turned on.", author: "Louis L’Amour" },
  { text: "There is no greater agony than bearing an untold story inside you.", author: "Maya Angelou" },
  { text: "Creativity takes courage.", author: "Henri Matisse" },
  { text: "A professional writer is an amateur who didn’t quit.", author: "Richard Bach" },
  { text: "Write what should not be forgotten.", author: "Isabel Allende" },
  { text: "We are all apprentices in a craft where no one ever becomes a master.", author: "Ernest Hemingway" },
  { text: "And may the Lord our God show us his approval and make our efforts successful. Yes, make our efforts successful!", author: "Psalm 90:17", nlt: true },
  { text: "You can always edit a bad page. You can’t edit a blank page.", author: "Jodi Picoult" },
  { text: "The scariest moment is always just before you start.", author: "Stephen King" },
  { text: "Faith is taking the first step even when you don’t see the whole staircase.", author: "Martin Luther King Jr." },
  { text: "Speak your mind, even if your voice shakes.", author: "Maggie Kuhn" },
  { text: "Your voice matters. Your story matters. Tell it.", author: "Unknown" },
  { text: "The Lord is my strength and shield. I trust him with all my heart. He helps me, and my heart is filled with joy.", author: "Psalm 28:7", nlt: true },
  { text: "This is my command—be strong and courageous! Do not be afraid or discouraged. For the Lord your God is with you wherever you go.", author: "Joshua 1:9", nlt: true },
  { text: "Every great story starts with someone who decided to write it down.", author: "Unknown" },
  { text: "The first draft is just you telling yourself the story.", author: "Terry Pratchett" },
  { text: "For I can do everything through Christ, who gives me strength.", author: "Philippians 4:13", nlt: true },
  { text: "Don’t tell me the moon is shining; show me the glint of light on broken glass.", author: "Anton Chekhov" },
  { text: "Words are, in my not-so-humble opinion, our most inexhaustible source of magic.", author: "J.K. Rowling" },
  { text: "The Lord is my light and my salvation—so why should I be afraid?", author: "Psalm 27:1", nlt: true },
  { text: "Almost all good writing begins with terrible first efforts. You need to start somewhere.", author: "Anne Lamott" },
  { text: "If there’s a book you want to read, but it hasn’t been written yet, then you must write it.", author: "Toni Morrison" },
  { text: "Trust in the Lord with all your heart; do not depend on your own understanding.", author: "Proverbs 3:5", nlt: true },
  { text: "Amateurs sit and wait for inspiration; the rest of us just get up and go to work.", author: "Stephen King" },
  { text: "We write to taste life twice, in the moment and in retrospect.", author: "Anaïs Nin" },
];

export default function Dashboard() {
  const { user } = useAuth();
  // The rotating quote is picked after mount. Picking it during render drew a
  // different random quote on the server and in the browser, so every dashboard
  // load threw React hydration error #418 and re-rendered the whole tree. Until
  // the pick lands, the first quote holds the space invisibly (same on both sides).
  const [quoteIdx, setQuoteIdx] = useState<number | null>(null);
  useEffect(() => { setQuoteIdx(Math.floor(Math.random() * WORKSPACE_QUOTES.length)); }, []);
  const quote = WORKSPACE_QUOTES[quoteIdx ?? 0];
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<ShelfFilter>("all");
  const [search, setSearch] = useState("");
  const [eraseMode, setEraseMode] = useState(false);
  const [erasingId, setErasingId] = useState<string | null>(null);
  const [confirmEraseProject, setConfirmEraseProject] = useState<Project | null>(null);
  const firstName = user?.user_metadata?.full_name?.split(" ")[0] || "";

  useEffect(() => {
    fetch("/api/project")
      .then((r) => r.json())
      .then((data) => {
        setProjects(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const activeProjects = projects.filter((p) => p.status !== "erased");
  const byStatus = filter === "all"
    ? activeProjects
    : projects.filter((p) => p.status === filter);
  // Title search, client-side over the projects already loaded (no new API).
  const q = search.trim().toLowerCase();
  const filtered = q ? byStatus.filter((p) => (p.title || "").toLowerCase().includes(q)) : byStatus;

  // Many books share a title ("Untitled Project"). Those get a second line with the
  // day they were started so they can be told apart. The project data is untouched.
  const titleCounts = new Map<string, number>();
  for (const p of projects) titleCounts.set(p.title, (titleCounts.get(p.title) || 0) + 1);
  const startedLine = (p: Project) =>
    (titleCounts.get(p.title) || 0) > 1 && p.created_at
      ? `Started ${new Date(p.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}`
      : undefined;

  const counts = {
    all: activeProjects.length,
    draft: projects.filter((p) => p.status === "draft").length,
    in_progress: projects.filter((p) => p.status === "in_progress").length,
    complete: projects.filter((p) => p.status === "complete").length,
    erased: projects.filter((p) => p.status === "erased").length,
  };

  const books: ShelfBook[] = filtered.map((p) => ({
    id: p.id,
    title: p.title,
    audience: p.audience,
    status: p.status,
    updated_at: p.updated_at,
    href: `/project/${p.id}`,
    subtitle: startedLine(p),
  }));

  async function eraseProject(projectId: string) {
    setErasingId(projectId);
    try {
      const response = await fetch(`/api/project/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "erased" }),
      });
      if (!response.ok) throw new Error("Could not move project");
      setProjects((prev) => prev.map((p) => p.id === projectId ? { ...p, status: "erased" as const } : p));
      setEraseMode(false);
    } finally {
      setErasingId(null);
    }
  }

  return (
    <PageShell>
      <Bookshelf
        ownerName={firstName}
        books={books}
        counts={counts}
        filter={filter}
        onFilter={setFilter}
        eraseMode={eraseMode}
        onToggleErase={() => setEraseMode((v) => !v)}
        onEraseClick={(book) => {
          const p = projects.find((x) => x.id === book.id);
          if (p) setConfirmEraseProject(p);
        }}
        erasingId={erasingId}
        loading={loading}
        quote={quote.nlt ? { ...quote, author: `${quote.author} (NLT)` } : quote}
        quoteHidden={quoteIdx === null}
        search={search}
        onSearch={setSearch}
        brand={<Wordmark variant="underline" width={390} />}
        aside={<UsageWidget />}
      />
      {quoteIdx !== null && quote.nlt && (
        <p style={{ margin: "28px auto 0", maxWidth: 640, padding: "0 16px", textAlign: "center", fontSize: 12, lineHeight: 1.5, color: "rgba(249,247,242,0.6)" }}>
          {NLT_CREDIT}
        </p>
      )}

      {confirmEraseProject && (
        <EraseDialog
          title={confirmEraseProject.title}
          onCancel={() => setConfirmEraseProject(null)}
          onErase={() => eraseProject(confirmEraseProject.id)}
        />
      )}
    </PageShell>
  );
}
