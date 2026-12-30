export const STATUS_COLORS: Record<string, string> = {
  draft: "#a0978a",
  in_progress: "#E05D3A",
  complete: "#7c6f5b",
  outlined: "#a0978a",
  generating: "#E05D3A",
  generated: "#7c6f5b",
  edited: "#7a7369",
  uploading: "#E05D3A",
  downloading: "#E05D3A",
  fetching: "#E05D3A",
  transcribing: "#7a7369",
  reading: "#7a7369",
  done: "#7c6f5b",
  failed: "#dc2626",
};

export const STATUS_LABELS: Record<string, string> = {
  uploading: "Uploading...",
  downloading: "Downloading...",
  fetching: "Fetching transcript...",
  transcribing: "Transcribing...",
  reading: "Reading...",
  done: "Done",
  failed: "Failed",
};

export const SPEAKER_COLORS = ["#E05D3A", "#8b8276", "#1A1816", "#a0978a"];
