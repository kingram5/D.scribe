"use client";

interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  compact?: boolean;
}

export default function Switch({ label, checked, onChange, disabled, compact }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      className={compact ? "ds-switch ds-switch-small" : "ds-switch"}
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  );
}
