import { useEffect, useState } from 'react';

/**
 * Keeps an element mounted briefly while its exit animation finishes,
 * so drawers, modals, mobile menus, and toasts glide out smoothly.
 */
export function useAnimatedPresence(open: boolean, durationMs = 240): {
  mounted: boolean;
  closing: boolean;
} {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const timer = window.setTimeout(() => setMounted(false), durationMs);
    return () => window.clearTimeout(timer);
  }, [open, mounted, durationMs]);

  return {
    mounted: open || mounted,
    closing: !open && mounted,
  };
}
