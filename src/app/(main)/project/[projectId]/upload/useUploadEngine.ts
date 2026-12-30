"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import { DocumentError, problemMessage, short, skippedMessage } from "@/lib/documents/errors";
import { preparePhoto } from "@/lib/documents/picture";
import { type DocumentPart } from "@/lib/documents/scan";
import { fileHash, fileKind, type ReadDocument, readDocument } from "@/lib/documents/read";
import { alreadyMessage, blankMessage, nothingMessage, type PageWork, pageWork, photosInOrder, readPages, shortOfInk } from "@/lib/documents/read-pages";
import { dropTake, keepTake, loadTakes, takeState, type UploadRow } from "@/lib/recording-vault";

type InputMode = "file" | "youtube";

// MediaRecorder container support differs per engine: iOS/iPadOS Safari
// records audio/mp4 and supports NEITHER webm variant — a webm-only list
// left the record button silently dead on every iPhone. First supported
// candidate wins; the backend allowlist already accepts all of these.
const RECORDER_MIME_CANDIDATES = [
  "audio/mp4",
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/ogg",
];

function extForMime(mimeType: string): string {
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("webm")) return "webm";
  return "ogg";
}

// fetch() cannot report upload progress; only XHR exposes upload.onprogress.
// A 30-90 minute talk over cellular is minutes of transfer — without progress
// the screen reads as frozen and users kill the tab, losing the whole upload.
function putWithProgress(
  url: string,
  file: File,
  contentType: string,
  onPercent: (pct: number) => void
): Promise<{ ok: boolean; status: number }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.timeout = 30 * 60_000; // a stalled connection must not hang forever
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onPercent(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status });
    xhr.onerror = () => resolve({ ok: false, status: 0 });
    xhr.ontimeout = () => resolve({ ok: false, status: 0 });
    xhr.onabort = () => resolve({ ok: false, status: -1 });
    xhr.send(file);
  });
}

async function readServerError(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    return body?.error || body?.message || fallback;
  } catch {
    return fallback;
  }
}

export interface TextPagesNote {
  pages: number[];
  uncheckedFrom?: number;
  /** The writer can still have them read as pictures, or go back to their text. */
  canRead: boolean;
  /** They will be read as pictures. */
  reading: boolean;
}

/** The same file under a name nothing else on the list has. */
function uniquelyNamed(file: File, taken: Set<string>): File {
  if (!taken.has(file.name)) return file;
  const [, base, ext] = /^(.*?)(\.[^.]*)?$/.exec(file.name)!;
  let n = 2;
  while (taken.has(`${base} (${n})${ext ?? ""}`)) n++;
  return new File([file], `${base} (${n})${ext ?? ""}`, { type: file.type, lastModified: file.lastModified });
}

export function useUploadEngine(projectId: string) {
  const [files, setFiles] = useState<File[]>([]);
  // A recording is a source too, but it belongs to the recorder that created
  // it. Keeping it out of `files` prevents a finished recording from jumping
  // into the separate "Your files" card and looking as though the app lost it.
  const [recordings, setRecordings] = useState<File[]>([]);
  // Sources already transcribed. Tracked by File, not by name: phones hand out
  // the same name for different files.
  const [sent, setSent] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<Record<string, string>>({});
  // Per-file transfer percentage (only meaningful while status is "uploading")
  const [uploadPercent, setUploadPercent] = useState<Record<string, number>>({});
  // Per-file server error messages — the server writes genuinely useful ones
  // ("File too large…", "Unsupported file type…", "out_of_ink") and they used
  // to die in a console that doesn't exist on a phone.
  const [uploadError, setUploadError] = useState<Record<string, string>>({});
  // Documents are opened here, in the browser, as soon as they are picked, so a
  // file that can't be read is explained on the card and never staged.
  const documents = useRef(new Map<File, { id: string; text: string }>());
  // Photos and scanned pages: opened at the same moment, but only read (1 Ink a
  // page) once the writer has seen the price and pressed Transcribe.
  const scans = useRef(new Map<File, PageWork & { parts: DocumentPart[] }>());
  // PDF pages that are mostly a picture but carry text: the text is used, free,
  // unless the writer asks for the pictures. `other` is the road not taken.
  type Way = { typed: { id: string; text: string } } | { work: PageWork & { parts: DocumentPart[] } };
  const otherWay = useRef(new Map<File, Way>());
  const [textPages, setTextPages] = useState<Record<string, TextPagesNote>>({});
  const [pageCounts, setPageCounts] = useState<Record<string, { left: number; total: number }>>({});
  /** A small look at each photo, so a sideways one can be turned before it is read. */
  const [photoViews, setPhotoViews] = useState<Record<string, { url: string; turn: number }>>({});
  const photoUrls = useRef(new Set<string>());
  useEffect(() => { const urls = photoUrls.current; return () => urls.forEach((u) => URL.revokeObjectURL(u)); }, []);
  const busy = useRef(false);
  const usedNames = useRef(new Set<string>());
  const [readingFile, setReadingFile] = useState<string | null>(null);
  const [fileNotes, setFileNotes] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [inputMode, setInputMode] = useState<InputMode>("file");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [youtubeError, setYoutubeError] = useState("");

  // Recording state with real MediaRecorder
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingError, setRecordingError] = useState("");
  const [seconds, setSeconds] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  // Set by finishRecording(); the recorder's onstop resolves it with the
  // finished take (or null when nothing was captured).
  const stopResolverRef = useRef<((file: File | null) => void) | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Bring back takes recorded here earlier but never transcribed.
  useEffect(() => {
    let cancelled = false;
    void loadTakes(projectId).then(async (kept) => {
      if (kept.length === 0) return;
      const uploads: UploadRow[] = await fetch(`/api/project/${projectId}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((p) => p?.audio_uploads ?? [])
        .catch(() => []);
      const takes: File[] = [];
      for (const take of kept) {
        const state = takeState(take.name, uploads);
        if (state === "transcribed") void dropTake(projectId, take.name);
        else if (state === "unsent") takes.push(take);
      }
      if (cancelled || takes.length === 0) return;
      setRecordings((prev) => [...takes.filter((t) => !prev.some((p) => p.name === t.name)), ...prev]);
    });
    return () => { cancelled = true; };
  }, [projectId]);

  const removeRecording = useCallback((file: File) => {
    setRecordings((prev) => prev.filter((f) => f !== file));
    void dropTake(projectId, file.name);
  }, [projectId]);

  const releaseMicrophone = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const toggleRecording = useCallback(async () => {
    if (isRecording) {
      // Pause without finalizing the file. Stopping here used to run onstop,
      // move a partial clip into the Upload card, and make "Pause" behave as
      // an irreversible save button.
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
        mediaRecorderRef.current.pause();
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsRecording(false);
      setIsPaused(true);
    } else if (isPaused) {
      if (mediaRecorderRef.current?.state === "paused") {
        mediaRecorderRef.current.resume();
        setIsRecording(true);
        setIsPaused(false);
        timerRef.current = setInterval(() => {
          setSeconds((s) => s + 1);
        }, 1000);
      }
    } else {
      // Start recording
      setRecordingError("");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        chunksRef.current = [];

        const mimeType = RECORDER_MIME_CANDIDATES.find((c) => MediaRecorder.isTypeSupported(c));
        if (!mimeType) {
          // Never leave the mic open on a failure path — the OS shows its
          // recording indicator while nothing records, which reads as spyware.
          releaseMicrophone();
          setRecordingError("This browser can't record audio. You can upload an audio file instead.");
          return;
        }
        const recorder = new MediaRecorder(stream, { mimeType });

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        recorder.onstop = () => {
          // Keep finished clips where they were made. The Your Files card is
          // for picked/dropped files; recording belongs to the Record card.
          let finished: File | null = null;
          if (chunksRef.current.length > 0) {
            const blob = new Blob(chunksRef.current, { type: mimeType });
            const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
            const file = new File([blob], `recording-${timestamp}.${extForMime(mimeType)}`, {
              type: mimeType,
            });
            setRecordings((prev) => [...prev, file]);
            // Also runs when the page is left mid-recording (the mic closing
            // ends the take), so that take is there on return.
            void keepTake(projectId, file);
            finished = file;
          }
          releaseMicrophone();
          // finishRecording() waits on this to hand the closed take to Transcribe.
          const resolve = stopResolverRef.current;
          stopResolverRef.current = null;
          resolve?.(finished);
        };

        mediaRecorderRef.current = recorder;
        recorder.start(1000); // collect data every second
        setIsRecording(true);
        setIsPaused(false);
        setSeconds(0);
        timerRef.current = setInterval(() => {
          setSeconds((s) => s + 1);
        }, 1000);
      } catch (err) {
        // Reaching here with a live stream means the RECORDER failed, not the
        // permission (NotSupportedError on an unsupported container, etc.) —
        // release the mic and tell the user the truth instead of logging
        // "access denied" for something that was granted.
        releaseMicrophone();
        const denied = err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "SecurityError");
        setRecordingError(
          denied
            ? "Microphone access was denied. Allow it in your browser settings to record."
            : "Recording couldn't start on this browser. You can upload an audio file instead."
        );
        console.error("Recording failed to start:", err);
      }
    }
  }, [isRecording, isPaused, releaseMicrophone, projectId]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsRecording(false);
    setIsPaused(false);
  }, []);

  // Close an open take (same as pressing Stop) and hand back the finished
  // file, so Transcribe can send a paused recording instead of sitting greyed
  // out (Kyle 2026-11-25). Pausing itself never saves or splits anything.
  // Resolves null when nothing was captured, or after 5 s if the browser
  // never fires onstop, so Transcribe can't hang.
  const finishRecording = useCallback((): Promise<File | null> => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") return Promise.resolve(null);
    return new Promise<File | null>((resolve) => {
      const timer = setTimeout(() => {
        if (stopResolverRef.current) {
          stopResolverRef.current = null;
          resolve(null);
        }
      }, 5000);
      stopResolverRef.current = (file) => {
        clearTimeout(timer);
        resolve(file);
      };
      stopRecording();
    });
  }, [stopRecording]);

  const addFiles = useCallback(async (picked: File[], dropped = false) => {
    if (picked.length === 0) return;
    setFileNotes([]);
    const isPhoto = (f: File) => "photo" in fileKind(f, dropped);
    for (const file of photosInOrder(picked, isPhoto, window.matchMedia("(pointer: coarse)").matches)) {
      const kind = fileKind(file, dropped);
      if ("audio" in kind) {
        setFiles((prev) => [...prev, file]);
        continue;
      }
      try {
        if ("problem" in kind) throw new DocumentError(kind.problem);
        setReadingFile(file.name);
        const photo = "photo" in kind ? await preparePhoto(file) : undefined;
        const { text, skippedPages, scan, textPictures }: ReadDocument = "photo" in kind
          ? { text: "", skippedPages: [], scan: { id: await fileHash(file), pages: [1], parts: [] } }
          : await readDocument(file, kind.document);
        // iPhones call every photo from the camera "image.jpg", and the list goes by name.
        const named = uniquelyNamed(file, usedNames.current);
        // Text pages that could be read as pictures count too: the writer may have asked for that before.
        const pictures = scan ?? textPictures?.scan;
        let work: Awaited<ReturnType<typeof pageWork>> | null = null;
        if (pictures) {
          const listed = [...scans.current.values(), ...[...otherWay.current.values()].flatMap((w) => ("work" in w ? [w.work] : []))];
          const twice = listed.some((w) => w.id === pictures.id);
          work = twice ? null : await pageWork(projectId, pictures, photo).catch(() => { throw new DocumentError("not_checked"); });
          if (!work?.left.length) {
            setFileNotes((prev) => [...prev, twice ? `${short(file.name)} is already on your list.` : alreadyMessage(file.name)]);
            continue;
          }
        }
        if (work && (scan || work.kept)) {
          // The typed pages that go with the pictures: those settled when it was first saved, if it was.
          const split = [scan, textPictures?.scan].find((s) => s?.pages.length === work!.pages.length) ?? pictures!;
          scans.current.set(named, { ...work, parts: split.parts });
          setPageCounts((prev) => ({ ...prev, [named.name]: { left: work!.left.length, total: work!.pages.length } }));
        } else {
          documents.current.set(named, { id: crypto.randomUUID(), text });
        }
        if (photo) {
          const url = URL.createObjectURL(photo);
          photoUrls.current.add(url);
          setPhotoViews((prev) => ({ ...prev, [named.name]: { url, turn: 0 } }));
        }
        if (textPictures && !work?.kept) {
          const { scan: read, pages, uncheckedFrom } = textPictures;
          if (read) otherWay.current.set(named, { work: { id: read.id, pages: read.pages, left: read.pages, parts: read.parts } });
          setTextPages((prev) => ({ ...prev, [named.name]: { pages, uncheckedFrom, canRead: !!read, reading: false } }));
        }
        usedNames.current.add(named.name);
        setFiles((prev) => [...prev, named]);
        if (skippedPages.length) setFileNotes((prev) => [...prev, skippedMessage(skippedPages, file.name)]);
      } catch (err) {
        if (!(err instanceof DocumentError)) console.error("Reading a document failed:", err);
        setFileNotes((prev) => [...prev, problemMessage(err instanceof DocumentError ? err.problem : "damaged", file.name)]);
      }
    }
    setReadingFile(null);
  }, [projectId]);

  const turnPhoto = useCallback((file: File) => {
    const work = scans.current.get(file);
    if (!work) return;
    const turn = ((work.turn ?? 0) + 90) % 360;
    work.turn = turn;
    setPhotoViews((prev) => ({ ...prev, [file.name]: { ...prev[file.name], turn } }));
  }, []);

  /** Read a file's text-carrying pictures as pictures, or go back to their text. */
  const switchTextPages = useCallback((file: File) => {
    const other = otherWay.current.get(file);
    if (!other) return;
    const work = scans.current.get(file);
    otherWay.current.set(file, work ? { work } : { typed: documents.current.get(file)! });
    scans.current.delete(file);
    documents.current.delete(file);
    if ("work" in other) scans.current.set(file, other.work);
    else documents.current.set(file, other.typed);
    setPageCounts((prev) => {
      const next = { ...prev };
      delete next[file.name];
      if ("work" in other) next[file.name] = { left: other.work.left.length, total: other.work.pages.length };
      return next;
    });
    setTextPages((prev) => ({ ...prev, [file.name]: { ...prev[file.name], reading: !prev[file.name].reading } }));
    setProgress((prev) => { const next = { ...prev }; delete next[file.name]; return next; });
  }, []);

  const removeFile = useCallback((file: File) => {
    setFiles((prev) => prev.filter((f) => f !== file));
    documents.current.delete(file);
    scans.current.delete(file);
    otherWay.current.delete(file);
    usedNames.current.delete(file.name);
    const without = <T,>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).filter(([name]) => name !== file.name));
    setPageCounts(without);
    setTextPages(without);
    setPhotoViews(without);
    setProgress(without);
    setUploadError(without);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void addFiles(Array.from(e.dataTransfer.files), true);
  }, [addFiles]);

  const handleFileInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const picked = Array.from(e.target.files ?? []);
      e.target.value = ""; // so a fixed copy with the same name can be picked again
      void addFiles(picked);
    },
    [addFiles]
  );

  // `extra` carries a take finished in this same click (finishRecording):
  // its setRecordings update hasn't reached this closure yet.
  async function uploadAll(extra: File[] = []) {
    if (busy.current) return; // a second tap, before the button has gone grey
    busy.current = true;
    setUploading(true);
    try {
      await sendAll(extra);
    } finally {
      busy.current = false;
      setUploading(false);
    }
  }

  async function sendAll(extra: File[]) {
    // Every page about to be read must be affordable before the first one is.
    const pagesNow = files.reduce((n, f) => n + (sent.includes(f) ? 0 : scans.current.get(f)?.left.length ?? 0), 0);
    const shortage = pagesNow ? await shortOfInk(pagesNow).catch(() => "We couldn't check your Ink just now, so nothing was read. Try again.") : null;

    for (const file of [...recordings, ...extra, ...files]) {
      if (sent.includes(file)) continue; // never transcribe (and bill) a source twice
      try {
        // Step 1: Get presigned R2 URL. Mobile browsers frequently report
        // file.type as "" for picker files — fall back to octet-stream, which
        // the server allowlist accepts.
        setProgress((p) => ({ ...p, [file.name]: "preparing" }));
        setUploadError((p) => {
          const next = { ...p };
          delete next[file.name];
          return next;
        });

        const work = scans.current.get(file);
        if (work) {
          const setLeft = (done: number, total: number) => setPageCounts((p) => ({ ...p, [file.name]: { left: total - done, total } }));
          let message = "";
          // Once any of it is in the book, which pages are pictures is settled.
          const settle = () => setTextPages((p) => (p[file.name] ? { ...p, [file.name]: { ...p[file.name], canRead: false } } : p));
          // The typed pages of a part-scanned PDF go first. They are free, so they are saved even without the Ink for the rest.
          if (work.parts.length) {
            setProgress((p) => ({ ...p, [file.name]: "uploading" }));
            const res = await fetch("/api/document", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ project_id: projectId, document_id: work.id, file_name: file.name, parts: work.parts, picture_pages: work.pages }),
            });
            if (!res.ok) message = await readServerError(res, "We couldn't save this file. Try again.");
            else settle();
          }
          if (!message && shortage) message = work.parts.length ? `The typed pages are saved. ${shortage}` : shortage;
          if (!message) {
            setProgress((p) => ({ ...p, [file.name]: "reading" }));
            const { error, blank } = await readPages(projectId, file, work, setLeft);
            message = error;
            // Not one word, and no typed pages either: there is no transcript, so don't call it done.
            if (blank.length === work.pages.length && !work.parts.length) {
              work.left = work.pages;
              message = nothingMessage(work.pages.length);
            }
            setLeft(work.pages.length - work.left.length, work.pages.length);
            if (work.left.length < work.pages.length) settle();
            if (blank.length && work.pages.length > 1 && !work.left.includes(blank[0])) setFileNotes((prev) => [...prev, blankMessage(blank, file.name)]);
          }
          if (message) setUploadError((p) => ({ ...p, [file.name]: message }));
          else setSent((prev) => [...prev, file]);
          setProgress((p) => ({ ...p, [file.name]: message ? "failed" : "done" }));
          continue;
        }

        const written = documents.current.get(file);
        if (written) {
          setProgress((p) => ({ ...p, [file.name]: "uploading" }));
          const res = await fetch("/api/document", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ project_id: projectId, document_id: written.id, file_name: file.name, text: written.text }),
          });
          const message = res.ok ? "" : await readServerError(res, "We couldn't save this file. Try again.");
          if (message) setUploadError((p) => ({ ...p, [file.name]: message }));
          else setSent((prev) => [...prev, file]);
          setProgress((p) => ({ ...p, [file.name]: message ? "failed" : "done" }));
          continue;
        }

        const declaredType = file.type || "application/octet-stream";
        const urlRes = await fetch("/api/audio/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            project_id: projectId,
            file_name: file.name,
            file_size: file.size,
            content_type: declaredType,
          }),
        });

        if (!urlRes.ok) {
          const message = await readServerError(urlRes, "Couldn't prepare the upload");
          setUploadError((p) => ({ ...p, [file.name]: message }));
          setProgress((p) => ({ ...p, [file.name]: "failed" }));
          continue;
        }

        const { upload_url, upload_id, content_type: signedType } = await urlRes.json();

        // Step 2: Upload directly to R2 — XHR for progress, one automatic
        // retry (tower handoffs and wifi→cellular transitions are the
        // EXPECTED case on mobile, not the exception). The Content-Type must
        // be exactly the value the server signed, never file.type.
        setProgress((p) => ({ ...p, [file.name]: "uploading" }));
        setUploadPercent((p) => ({ ...p, [file.name]: 0 }));

        const putOnce = () =>
          putWithProgress(upload_url, file, signedType || declaredType, (pct) =>
            setUploadPercent((p) => ({ ...p, [file.name]: pct }))
          );

        let r2Res = await putOnce();
        if (!r2Res.ok) {
          setUploadPercent((p) => ({ ...p, [file.name]: 0 }));
          r2Res = await putOnce();
        }

        if (!r2Res.ok) {
          setUploadError((p) => ({
            ...p,
            [file.name]:
              r2Res.status > 0
                ? `Storage rejected the upload (HTTP ${r2Res.status})`
                : "Connection dropped during upload — check your network and try again",
          }));
          setProgress((p) => ({ ...p, [file.name]: "failed" }));
          continue;
        }

        // Step 3: Trigger transcription
        setProgress((p) => ({ ...p, [file.name]: "transcribing" }));

        const txRes = await fetch("/api/transcribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ audio_upload_id: upload_id }),
        });

        if (!txRes.ok) {
          const message = await readServerError(txRes, "Transcription failed");
          setUploadError((p) => ({ ...p, [file.name]: message }));
        }
        setProgress((p) => ({
          ...p,
          [file.name]: txRes.ok ? "done" : "failed",
        }));
        if (txRes.ok) {
          setSent((prev) => [...prev, file]);
          void dropTake(projectId, file.name);
        }
      } catch (err) {
        console.error("Upload error:", err);
        setUploadError((p) => ({ ...p, [file.name]: "Something went wrong — try again" }));
        setProgress((p) => ({ ...p, [file.name]: "failed" }));
      }
    }
  }

  async function handleYoutubeSubmit() {
    if (!youtubeUrl.trim()) return;
    setYoutubeError("");
    setUploading(true);

    const label =
      youtubeUrl.length > 50
        ? youtubeUrl.substring(0, 50) + "..."
        : youtubeUrl;

    setProgress((p) => ({ ...p, [label]: "fetching" }));

    const res = await fetch("/api/audio/youtube", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ youtube_url: youtubeUrl, project_id: projectId }),
    });

    if (res.ok) {
      const result = await res.json();
      setProgress((p) => ({
        ...p,
        [label]: result.transcribed ? "done" : "failed",
      }));
    } else {
      const err = await res.json();
      setYoutubeError(err.error || "Failed to get transcript");
      setProgress((p) => ({ ...p, [label]: "failed" }));
    }

    setYoutubeUrl("");
    setUploading(false);
  }

  const progressEntries = Object.entries(progress);
  const unsent = [...recordings, ...files].filter((f) => !sent.includes(f));
  const pagesToRead = files.reduce((n, f) => n + (sent.includes(f) ? 0 : pageCounts[f.name]?.left ?? 0), 0);
  // A new take after a finished batch is unsent work, not "all done".
  const allDone =
    unsent.length === 0 && !isRecording && !isPaused &&
    progressEntries.length > 0 &&
    progressEntries.every(([, status]) => status === "done");

  // A paused take counts: Transcribe closes it first (finishRecording).
  const canInitialize =
    files.length > 0 || recordings.length > 0 || (isPaused && seconds > 0) || youtubeUrl.trim().length > 5;

  // Sources the next tap should send. A source that already failed is left out,
  // so a file the server refuses can't trap the writer on this step.
  const hasUnsent =
    (isPaused && seconds > 0) || unsent.some((f) => progress[f.name] !== "failed");
  // What leaving right now would interrupt or leave behind (null = nothing).
  const leaveMessage = isRecording
    ? "You're still recording"
    : uploading
      ? "What you added is still being sent"
      : unsent.length > 0 || (isPaused && seconds > 0)
        ? "What you added hasn't been transcribed yet"
        : null;
  const leaveAdvice = isRecording
    ? "Press Stop, then Transcribe, and it becomes part of your book."
    : uploading
      ? "Give it a moment to finish."
      : "Press Transcribe first and it becomes part of your book.";

  return {
    // File state
    files,
    recordings,
    sent,
    removeRecording,
    removeFile,
    pageCounts,
    textPages,
    switchTextPages,
    photoViews,
    turnPhoto,
    pagesToRead,
    uploading,
    progress,
    uploadPercent,
    uploadError,
    readingFile,
    fileNotes,
    dragging,
    setDragging,
    inputMode,
    setInputMode,
    youtubeUrl,
    setYoutubeUrl,
    youtubeError,
    setYoutubeError,

    // Recording state
    isRecording,
    isPaused,
    recordingError,
    seconds,
    toggleRecording,
    stopRecording,
    finishRecording,

    // Handlers
    handleDrop,
    handleFileInput,
    uploadAll,
    handleYoutubeSubmit,

    // Computed
    progressEntries,
    allDone,
    canInitialize,
    hasUnsent,
    leaveMessage,
    leaveAdvice,
  };
}
