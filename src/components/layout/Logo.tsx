import { Link } from 'react-router-dom';
import { cn } from '../../lib/cn';

/**
 * The gold seal lives in public/logo.svg, so the app, the standalone asset and
 * the brand sheet always show the same drawing.
 */
function LogoMark({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/logo.svg"
      width={size}
      height={size}
      alt=""
      draggable={false}
      className={cn('shrink-0 drop-shadow-[0_1px_2px_rgba(120,92,37,0.3)]', className)}
    />
  );
}

export function Logo({
  to = '/',
  className,
  compact = false,
}: {
  to?: string;
  className?: string;
  compact?: boolean;
}) {
  return (
    <Link
      to={to}
      className={cn('inline-flex items-center gap-2.5 rounded-lg', className)}
      aria-label="Spendly home"
    >
      <LogoMark />
      {!compact ? (
        <span className="font-display text-[23px] leading-none tracking-[-0.012em] text-ink">
          Spendly
        </span>
      ) : null}
    </Link>
  );
}
