"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import PageShell from "@/components/ui/PageShell";
import Spinner from "@/components/ui/Spinner";
import WritingImport from "@/components/entries/WritingImport";
import { isEntryBook } from "@/lib/book-format";

/** Finished writing for a devotional or collection. Other books go back to Upload. */
export default function WritingPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const [themes, setThemes] = useState<string[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/project/${projectId}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((p) => {
        if (!alive) return;
        if (!isEntryBook(p)) { router.replace(`/project/${projectId}/upload`); return; }
        setThemes([...new Set<string>((p.chapters ?? []).map((c: { theme?: string | null }) => c.theme ?? ""))].filter(Boolean));
      });
    return () => { alive = false; };
  }, [projectId, router]);

  return (
    <PageShell projectId={projectId} currentStep="upload" hideFooterNav>
      <div style={{ flex: 1, minHeight: 0, overflow: "hidden auto" }}>
        {themes ? <WritingImport projectId={projectId} themes={themes} onDone={() => router.push(`/project/${projectId}/analysis`)} /> : <Spinner />}
      </div>
    </PageShell>
  );
}
