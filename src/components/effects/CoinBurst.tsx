import { useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { prefersReducedMotion } from '../../lib/preferences';

/** Sixteen deterministic coins, so every burst looks the same without randomness in render. */
const COINS = Array.from({ length: 16 }, (_, index) => {
  const angle = (Math.PI * 2 * index) / 16 + 0.22;
  const distance = 86 + (index % 5) * 24;
  return {
    dx: Math.cos(angle) * distance,
    dy: Math.sin(angle) * distance * 0.62 - 34,
    rotation: (index % 2 === 0 ? 1 : -1) * (200 + index * 14),
    delay: (index % 4) * 28,
    size: 5 + (index % 3) * 2,
  };
});

/**
 * A short gold shower for a savings goal that just reached its target.
 * It sits above dialogs, never blocks a click, and does not render at all when
 * the user asks for less motion.
 */
export function CoinBurst({ trigger }: { trigger: number }) {
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!trigger || prefersReducedMotion()) return;
    setActive(true);
    const timer = window.setTimeout(() => setActive(false), 1500);
    return () => window.clearTimeout(timer);
  }, [trigger]);

  if (!active) return null;

  return createPortal(
    <div
      key={trigger}
      className="pointer-events-none fixed inset-0 z-[80] overflow-hidden"
      aria-hidden
    >
      <div className="absolute left-1/2 top-[46%]">
        <span className="burst-ring" />
        {COINS.map((coin, index) => (
          <span
            key={index}
            className="burst-coin"
            style={
              {
                width: `${coin.size}px`,
                height: `${coin.size}px`,
                animationDelay: `${coin.delay}ms`,
                '--dx': `${coin.dx}px`,
                '--dy': `${coin.dy}px`,
                '--rot': `${coin.rotation}deg`,
              } as CSSProperties
            }
          />
        ))}
      </div>
    </div>,
    document.body,
  );
}
