import { useLayoutEffect, useRef, type PointerEvent } from "react";

// Keep the real link and its keyboard behavior. Only a hovering pointer pulls it.
export const magnetic = {
  onPointerMove({ currentTarget: link, pointerType, clientX, clientY }: PointerEvent<HTMLAnchorElement>) {
    if (pointerType === "touch" || !matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) return;
    const box = link.getBoundingClientRect();
    link.style.setProperty("--pull-x", `${((clientX - box.left) / box.width - 0.5) * 12}px`);
    link.style.setProperty("--pull-y", `${((clientY - box.top) / box.height - 0.5) * 8}px`);
  },
  onPointerLeave({ currentTarget: link }: PointerEvent<HTMLAnchorElement>) {
    link.style.removeProperty("--pull-x");
    link.style.removeProperty("--pull-y");
  },
};

// Measure both elements before the first paint, including portaled and fixed menus.
export function useMenuOrigin(open: boolean) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const button = buttonRef.current;
    if (!open || !menu || !button || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const from = button.getBoundingClientRect();
    const to = menu.getBoundingClientRect();
    menu.style.transformOrigin = `${from.left + from.width / 2 - to.left}px ${from.top + from.height / 2 - to.top}px`;
    const animation = menu.animate([
      { transform: "scale(.2)", opacity: 0 },
      { transform: "scale(1.014)", opacity: 1, offset: .78 },
      { transform: "scale(1)", opacity: 1 },
    ], { duration: 280, easing: "cubic-bezier(.22,.75,.24,1)" });
    return () => animation.cancel();
  }, [open]);

  return { buttonRef, menuRef };
}
