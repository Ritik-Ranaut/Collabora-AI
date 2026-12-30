import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { ROLE_LABELS } from '../constants/roles.js';

export function Field({ id, label, error, hint, children }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
      </label>
      {children}
      {hint && !error ? <p className="text-xs text-muted">{hint}</p> : null}
      {error ? (
        <p role="alert" className="text-xs font-medium text-down">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function TextInput({ className = '', ...props }) {
  return (
    <input
      {...props}
      className={`w-full rounded-md border border-line bg-paper/50 px-3 py-2 text-sm text-ink placeholder:text-muted/70 transition focus:border-accent focus:bg-panel focus:outline-none ${className}`}
    />
  );
}

export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  placeholder,
  ...props
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <TextInput
        id={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        placeholder={placeholder}
        className="pr-10"
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        className="absolute inset-y-0 right-0 flex items-center px-3 text-muted hover:text-ink"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

export function AlertBanner({ tone = 'error', children }) {
  const styles =
    tone === 'success'
      ? 'border-ok/30 bg-ok/5 text-ok'
      : tone === 'warn'
        ? 'border-warn/30 bg-warn/5 text-warn'
        : 'border-down/30 bg-down/5 text-down';

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-md border px-3.5 py-2.5 text-sm leading-5 ${styles}`}
    >
      {children}
    </div>
  );
}

export function RoleBadge({ role }) {
  const label = ROLE_LABELS[role] || role;
  const tone =
    role === 'platform_admin'
      ? 'border-accent/40 bg-accent/10 text-accent'
      : role === 'workspace_admin'
        ? 'border-warn/40 bg-warn/10 text-warn'
        : 'border-line bg-paper text-muted';

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wide ${tone}`}
    >
      {label}
    </span>
  );
}

export function extractFieldErrors(error) {
  const map = {};
  if (Array.isArray(error?.details)) {
    for (const item of error.details) {
      if (item?.field && item?.message && !map[item.field]) {
        map[item.field] = item.message;
      }
    }
  }
  return map;
}

export function PasswordStrength({ password }) {
  const rules = [
    { label: '8+ chars', ok: password.length >= 8 },
    { label: 'Lowercase', ok: /[a-z]/.test(password) },
    { label: 'Uppercase', ok: /[A-Z]/.test(password) },
    { label: 'Number', ok: /[0-9]/.test(password) },
  ];

  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {rules.map((rule) => (
        <span
          key={rule.label}
          className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
            rule.ok
              ? 'border-ok/30 bg-ok/10 text-ok'
              : 'border-line bg-paper/60 text-muted'
          }`}
        >
          {rule.ok ? '✓ ' : ''}
          {rule.label}
        </span>
      ))}
    </div>
  );
}
