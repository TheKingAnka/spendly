import { Link } from 'react-router-dom';
import { Logo } from '../components/layout/Logo';
import { Button } from '../components/ui';

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5 px-6 text-center">
      <Logo />
      <div>
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-gold-dark">
          404
        </p>
        <h1 className="mt-2 font-display text-[40px] leading-tight text-ink">Page not found</h1>
        <p className="mt-1 text-[13.5px] text-muted">That page does not exist in Spendly.</p>
      </div>
      <Link to="/">
        <Button>Back to dashboard</Button>
      </Link>
    </div>
  );
}
