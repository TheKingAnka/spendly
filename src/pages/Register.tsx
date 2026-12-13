import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { AuthLayout } from '../components/layout/AuthLayout';
import { useAuth } from '../context/AuthContext';
import { Button, Field, Input } from '../components/ui';
import { ApiError } from '../lib/api';

export default function RegisterPage() {
  const { user, loading, register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  if (!loading && user) return <Navigate to="/" replace />;

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setFields({});

    const localErrors: Record<string, string> = {};
    if (name.trim().length < 2) localErrors.name = 'Enter your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) localErrors.email = 'Enter a valid email address.';
    if (password.length < 8) localErrors.password = 'Use at least 8 characters.';
    if (Object.keys(localErrors).length > 0) {
      setFields(localErrors);
      setError('Check the fields below.');
      return;
    }

    setSubmitting(true);
    try {
      await register(name.trim(), email.trim().toLowerCase(), password);
      navigate('/', { replace: true });
    } catch (cause) {
      if (cause instanceof ApiError) {
        setError(cause.message);
        setFields(cause.fields);
      } else {
        setError('Could not create your account. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <div className="mb-7">
        <h2 className="font-display text-[34px] leading-tight text-ink">Create your account</h2>
        <p className="mt-1.5 text-[13.5px] text-muted">
          Start with a clean slate. It takes less than a minute.
        </p>
      </div>

      {error ? (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2 rounded-xl border border-negative/25 bg-negative-soft px-3.5 py-3 text-[13px] text-negative"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Full name" htmlFor="name" error={fields.name}>
          <Input
            id="name"
            name="name"
            autoComplete="name"
            placeholder="Alex Morgan"
            value={name}
            onChange={(event) => setName(event.target.value)}
            invalid={Boolean(fields.name)}
            required
          />
        </Field>

        <Field label="Email address" htmlFor="email" error={fields.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            invalid={Boolean(fields.email)}
            required
          />
        </Field>

        <Field
          label="Password"
          htmlFor="password"
          error={fields.password}
          hint={fields.password ? undefined : 'At least 8 characters.'}
        >
          <div className="relative">
            <Input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Choose a password"
              className="pr-11"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              invalid={Boolean(fields.password)}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted hover:text-ink"
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>

        <Button type="submit" size="lg" className="w-full" loading={submitting} iconRight={ArrowRight}>
          Create account
        </Button>
      </form>

      <p className="mt-4 text-center text-[11.5px] leading-relaxed text-muted">
        Your password is stored only as a salted hash. Your financial data is visible to no one but
        you.
      </p>

      <p className="mt-6 text-center text-[13px] text-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-gold-dark hover:underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
