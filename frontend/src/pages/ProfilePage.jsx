import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Mail, Plus, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { resendVerification } from '../api/auth.js';
import { fetchMyProfile, updateMyProfile } from '../api/users.js';
import {
  AlertBanner,
  extractFieldErrors,
  Field,
  RoleBadge,
  TextInput,
} from '../components/FormField.jsx';
import { useAuthStore } from '../stores/authStore.js';

function TagEditor({ id, label, values, onChange, placeholder }) {
  const [draft, setDraft] = useState('');

  function addTag() {
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (values.length >= 25) return;
    if (values.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      setDraft('');
      return;
    }
    onChange([...values, trimmed.slice(0, 50)]);
    setDraft('');
  }

  function removeTag(target) {
    onChange(values.filter((item) => item !== target));
  }

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <div className="flex gap-2">
        <TextInput
          id={id}
          type="text"
          placeholder={placeholder}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              addTag();
            }
          }}
        />
        <button
          type="button"
          onClick={addTag}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-panel px-3 py-2 text-sm text-ink transition hover:border-ink/40"
        >
          <Plus className="h-4 w-4" />
          Add
        </button>
      </div>
      {values.length > 0 ? (
        <div className="flex flex-wrap gap-2 pt-1">
          {values.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1 text-xs text-ink"
            >
              {tag}
              <button
                type="button"
                onClick={() => removeTag(tag)}
                aria-label={`Remove ${tag}`}
                className="text-muted hover:text-down"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted">No items added yet.</p>
      )}
    </div>
  );
}

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ProfilePage() {
  const location = useLocation();
  const queryClient = useQueryClient();
  const setUser = useAuthStore((state) => state.setUser);

  const profileQuery = useQuery({
    queryKey: ['me', 'profile'],
    queryFn: ({ signal }) => fetchMyProfile(signal),
  });

  const user = profileQuery.data?.user;

  const [fullName, setFullName] = useState('');
  const [professionalRole, setProfessionalRole] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bio, setBio] = useState('');
  const [skills, setSkills] = useState([]);
  const [interests, setInterests] = useState([]);
  const [fieldErrors, setFieldErrors] = useState({});
  const [feedback, setFeedback] = useState(null);
  const [verifyFeedback, setVerifyFeedback] = useState(null);

  useEffect(() => {
    if (!user) return;
    setFullName(user.fullName || '');
    setProfessionalRole(user.professionalRole || '');
    setAvatarUrl(user.avatarUrl || '');
    setBio(user.bio || '');
    setSkills(Array.isArray(user.skills) ? user.skills : []);
    setInterests(Array.isArray(user.interests) ? user.interests : []);
    setUser(user);
  }, [user, setUser]);

  const updateMutation = useMutation({
    mutationFn: updateMyProfile,
    onSuccess(data) {
      setUser(data.user);
      queryClient.setQueryData(['me', 'profile'], (prev) => ({
        ...prev,
        user: data.user,
      }));
      setFieldErrors({});
      setFeedback({ tone: 'success', text: 'Profile updated successfully.' });
    },
    onError(error) {
      setFieldErrors(extractFieldErrors(error));
      setFeedback({ tone: 'error', text: error.message || 'Could not save profile.' });
    },
  });

  const resendMutation = useMutation({
    mutationFn: resendVerification,
    onSuccess(data) {
      setVerifyFeedback({ tone: 'success', text: data.message });
    },
    onError(error) {
      setVerifyFeedback({
        tone: 'error',
        text: error.message || 'Unable to resend verification email.',
      });
    },
  });

  function handleSubmit(event) {
    event.preventDefault();
    setFeedback(null);
    setFieldErrors({});

    updateMutation.mutate({
      fullName: fullName.trim(),
      professionalRole: professionalRole.trim(),
      avatarUrl: avatarUrl.trim(),
      bio: bio.trim(),
      skills,
      interests,
    });
  }

  if (profileQuery.isLoading) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-10">
        <div className="rounded-lg border border-line bg-panel p-6 text-sm text-muted">
          Loading profile...
        </div>
      </main>
    );
  }

  if (profileQuery.isError) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-10">
        <AlertBanner tone="error">
          {profileQuery.error?.message || 'Unable to load your profile.'}
        </AlertBanner>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-6">
        <div className="flex items-center gap-4">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={user?.fullName || 'Profile picture'}
              className="h-16 w-16 rounded-full border border-line object-cover bg-paper"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-full border border-line bg-accent/10 font-mono text-lg font-semibold text-accent">
              {getInitials(user?.fullName)}
            </div>
          )}
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">
              {user?.fullName}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <RoleBadge role={user?.role} />
              <span className="text-sm text-muted">{user?.email}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {user?.isEmailVerified ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-ok/30 bg-ok/10 px-3 py-1 text-xs font-medium text-ok">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Email verified
            </span>
          ) : (
            <button
              type="button"
              onClick={() => resendMutation.mutate()}
              disabled={resendMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-md border border-warn/40 bg-warn/10 px-3 py-1.5 text-xs font-medium text-warn transition hover:bg-warn/15 disabled:opacity-60"
            >
              <Mail className="h-3.5 w-3.5" />
              {resendMutation.isPending ? 'Sending...' : 'Verify email'}
            </button>
          )}
        </div>
      </div>

      {location.state?.welcomeBanner && !user?.isEmailVerified ? (
        <div className="mt-5">
          <AlertBanner tone="warn">
            Your account is ready. We sent a verification link to{' '}
            <strong>{user?.email}</strong>.
          </AlertBanner>
        </div>
      ) : null}

      {verifyFeedback ? (
        <div className="mt-5">
          <AlertBanner tone={verifyFeedback.tone}>{verifyFeedback.text}</AlertBanner>
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="mt-6 space-y-6 rounded-xl border border-line bg-panel p-6"
        noValidate
      >
        <div>
          <h2 className="text-lg font-semibold text-ink">Profile details</h2>
          <p className="mt-1 text-sm text-muted">
            Share your background so teammates and collaborative workflows have context.
          </p>
        </div>

        {feedback ? (
          <AlertBanner tone={feedback.tone}>{feedback.text}</AlertBanner>
        ) : null}

        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="profile-name" label="Full name" error={fieldErrors.fullName}>
            <TextInput
              id="profile-name"
              type="text"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
            />
          </Field>

          <Field
            id="profile-role"
            label="Professional role"
            error={fieldErrors.professionalRole}
            hint="Example: Systems Researcher, Policy Analyst"
          >
            <TextInput
              id="profile-role"
              type="text"
              placeholder="Your role or discipline"
              value={professionalRole}
              onChange={(event) => setProfessionalRole(event.target.value)}
            />
          </Field>
        </div>

        <Field
          id="profile-email"
          label="Email address"
          hint="Email changes are disabled during this phase."
        >
          <TextInput id="profile-email" type="email" value={user?.email || ''} disabled />
        </Field>

        <Field
          id="profile-avatar"
          label="Profile picture URL"
          error={fieldErrors.avatarUrl}
          hint="Use an https:// or relative image URL."
        >
          <TextInput
            id="profile-avatar"
            type="url"
            placeholder="https://example.org/avatar.png"
            value={avatarUrl}
            onChange={(event) => setAvatarUrl(event.target.value)}
          />
        </Field>

        <Field
          id="profile-bio"
          label="Bio"
          error={fieldErrors.bio}
          hint={`${bio.length}/500 characters`}
        >
          <textarea
            id="profile-bio"
            rows={4}
            maxLength={500}
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            placeholder="Briefly describe the problems you care about and how you collaborate."
            className="w-full rounded-md border border-line bg-paper/50 px-3 py-2 text-sm text-ink placeholder:text-muted/70 transition focus:border-accent focus:bg-panel focus:outline-none"
          />
        </Field>

        <div className="grid gap-6 sm:grid-cols-2">
          <TagEditor
            id="profile-skills"
            label="Skills"
            values={skills}
            onChange={setSkills}
            placeholder="Add a skill and press Enter"
          />
          <TagEditor
            id="profile-interests"
            label="Interests"
            values={interests}
            onChange={setInterests}
            placeholder="Add an interest and press Enter"
          />
        </div>

        <div className="flex justify-end border-t border-line pt-5">
          <button
            type="submit"
            disabled={updateMutation.isPending}
            className="rounded-md bg-accent px-5 py-2.5 text-sm font-medium text-white transition hover:bg-accent/90 disabled:opacity-60"
          >
            {updateMutation.isPending ? 'Saving...' : 'Save profile'}
          </button>
        </div>
      </form>
    </main>
  );
}
