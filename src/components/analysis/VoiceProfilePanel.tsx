import type { VoiceProfile } from "@/types";
import GlassCard from "@/components/ui/GlassCard";
import PanelTitle from "@/components/ui/PanelTitle";

// The model returns voice-profile fields as either a string or a string[], and stored rows carry
// both shapes, so the declared VoiceProfile type does not describe the data. Read every field
// through these two helpers. Kyle 2026-09-21: opening Voice Profile crashed the whole page with
// "signature_phrases.map is not a function" on a profile whose fields came back as prose.
// Follow-up worth doing separately: normalise on write in /api/analyze/voice-profile.
export function asList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  // Split on semicolons, pipes and newlines only. Items routinely contain commas
  // ("like I said" (appears 2 times, signals circling back)), so commas are not separators.
  if (typeof value === "string") return value.split(/\s*[;|]\s*|\s*\n\s*/).map((s) => s.trim()).filter(Boolean);
  return [];
}

export function asText(value: unknown): string {
  if (Array.isArray(value)) return value.filter(Boolean).map(String).join(", ");
  if (value == null) return "";
  return String(value);
}

export default function VoiceProfilePanel({ voice }: { voice: VoiceProfile | null | undefined }) {
  return (
    <GlassCard style={{ padding: 32 }}>
      <PanelTitle>Voice Profile</PanelTitle>
      {voice?.verdict && (
        <p style={{
          marginTop: 20,
          fontFamily: "var(--font-lora), serif",
          fontStyle: "italic",
          fontSize: 26,
          lineHeight: 1.3,
          color: "#2C2419",
          maxWidth: 640,
        }}>
          {asText(voice.verdict)}
        </p>
      )}
      {voice ? (
        <div className="ds-voice-grid" style={{ marginTop: 16, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div>
            <label style={{ fontSize: 11, textTransform: "uppercase", fontWeight: 600, color: "#a0978a", letterSpacing: "0.08em" }}>
              Tone
            </label>
            <p style={{ fontSize: 14, color: "#191816", marginTop: 4 }}>
              {asText(voice.tone)}
            </p>
          </div>
          <div>
            <label style={{ fontSize: 11, textTransform: "uppercase", fontWeight: 600, color: "#a0978a", letterSpacing: "0.08em" }}>
              Vocabulary Level
            </label>
            <p style={{ fontSize: 14, color: "#191816", marginTop: 4 }}>
              {asText(voice.vocabulary_level)}
            </p>
          </div>
          <div>
            <label style={{ fontSize: 11, textTransform: "uppercase", fontWeight: 600, color: "#a0978a", letterSpacing: "0.08em" }}>
              Formality
            </label>
            <p style={{ fontSize: 14, color: "#191816", marginTop: 4 }}>
              {asText(voice.formality_score)}/5
            </p>
          </div>
          {asList(voice.signature_phrases).length > 0 && (
            <div>
              <label style={{ fontSize: 11, textTransform: "uppercase", fontWeight: 600, color: "#a0978a", letterSpacing: "0.08em" }}>
                Signature Phrases
              </label>
              <div style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: 4 }}>
                {asList(voice.signature_phrases).map((p, i) => (
                  <span key={i} style={{
                    fontSize: 12,
                    padding: "2px 8px",
                    background: "rgba(180,83,9,0.08)",
                    borderRadius: 12,
                    color: "#7a7369",
                  }}>
                    {p}
                  </span>
                ))}
              </div>
            </div>
          )}
          {asList(voice.avoid).length > 0 && (
            <div style={{ gridColumn: "1 / -1" }}>
              <label style={{ fontSize: 11, textTransform: "uppercase", fontWeight: 600, color: "#B3352C", letterSpacing: "0.08em" }}>
                Never in this voice
              </label>
              <div style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: 4 }}>
                {asList(voice.avoid).map((a, i) => (
                  <span key={i} style={{
                    fontSize: 12,
                    padding: "2px 8px",
                    background: "rgba(179,53,44,0.07)",
                    borderRadius: 12,
                    color: "#8a4a44",
                    textDecoration: "line-through",
                    textDecorationColor: "rgba(179,53,44,0.4)",
                  }}>
                    {a}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <p style={{ color: "#a0978a", marginTop: 16 }}>No voice profile yet.</p>
      )}
    </GlassCard>
  );
}
