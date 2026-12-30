import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Activity } from 'lucide-react';
import { createProblem, createWorkspace } from '../api/workspaces.js';
import { DOMAIN_LABELS, formatRelativeTime, humanizeAction } from '../lib/utils.js';
import { AlertBanner, Field } from './FormField.jsx';
import { Button, Dialog, EmptyState, Input, Select, Textarea } from './ui/primitives.jsx';

export function CreateWorkspaceDialog({ open, onOpenChange, onCreated }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [domain, setDomain] = useState('other');
  const [visibility, setVisibility] = useState('invite_only');
  const [error, setError] = useState('');

  const mutation = useMutation({
    mutationFn: createWorkspace,
    onSuccess(workspace) {
      queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setName('');
      setDescription('');
      setDomain('other');
      setVisibility('invite_only');
      setError('');
      onOpenChange(false);
      onCreated?.(workspace);
    },
    onError(err) {
      setError(err.message || 'Could not create workspace.');
    },
  });

  function handleSubmit(event) {
    event.preventDefault();
    setError('');
    if (name.trim().length < 2) {
      setError('Workspace name must be at least 2 characters.');
      return;
    }
    mutation.mutate({
      name: name.trim(),
      description: description.trim(),
      domain,
      visibility,
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Create workspace"
      description="Organize teammates, real-world problems, evidence, and collaborative workflows."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
        <Field id="ws-name" label="Workspace name">
          <Input
            id="ws-name"
            placeholder="Urban Climate Resilience Lab"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </Field>
        <Field id="ws-desc" label="Description">
          <Textarea
            id="ws-desc"
            placeholder="What real-world problem domain does this workspace tackle?"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="ws-domain" label="Domain">
            <Select
              id="ws-domain"
              value={domain}
              onChange={(event) => setDomain(event.target.value)}
            >
              {Object.entries(DOMAIN_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="ws-vis" label="Visibility">
            <Select
              id="ws-vis"
              value={visibility}
              onChange={(event) => setVisibility(event.target.value)}
            >
              <option value="invite_only">Invite only</option>
              <option value="private">Private</option>
            </Select>
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Creating...' : 'Create workspace'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function splitCommaList(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function CreateProblemDialog({ open, onOpenChange, workspaceId, onCreated }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('medium');
  const [status, setStatus] = useState('open');
  const [category, setCategory] = useState('');
  const [tags, setTags] = useState('');
  const [constraints, setConstraints] = useState('');
  const [successCriteria, setSuccessCriteria] = useState('');
  const [error, setError] = useState('');

  const mutation = useMutation({
    mutationFn: (payload) => createProblem(workspaceId, payload),
    onSuccess(problem) {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'problems'] });
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] });
      queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['explore', 'problems'] });
      setTitle('');
      setSummary('');
      setDescription('');
      setPriority('medium');
      setStatus('open');
      setCategory('');
      setTags('');
      setConstraints('');
      setSuccessCriteria('');
      setError('');
      onOpenChange(false);
      onCreated?.(problem);
    },
    onError(err) {
      setError(err.message || 'Could not submit problem.');
    },
  });

  function handleSubmit(event) {
    event.preventDefault();
    setError('');
    if (title.trim().length < 4) {
      setError('Problem title must be at least 4 characters.');
      return;
    }

    mutation.mutate({
      title: title.trim(),
      summary: summary.trim(),
      description: description.trim(),
      priority,
      status,
      category: category.trim(),
      tags: splitCommaList(tags),
      constraints: splitCommaList(constraints),
      successCriteria: splitCommaList(successCriteria),
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Submit a problem"
      description="Frame the problem clearly so teammates and future AI workflows can evaluate evidence."
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
        <Field id="prob-title" label="Problem title">
          <Input
            id="prob-title"
            placeholder="Reduce peak-hour cooling load in municipal transit hubs"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
          />
        </Field>
        <Field id="prob-summary" label="Short summary">
          <Input
            id="prob-summary"
            placeholder="One-line framing of who is affected and what needs solving"
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
          />
        </Field>
        <Field id="prob-desc" label="Detailed description">
          <Textarea
            id="prob-desc"
            rows={4}
            placeholder="Provide background context, observed symptoms, and relevant history."
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="prob-priority" label="Priority">
            <Select
              id="prob-priority"
              value={priority}
              onChange={(event) => setPriority(event.target.value)}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </Select>
          </Field>
          <Field id="prob-status" label="Initial status">
            <Select
              id="prob-status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="draft">Draft</option>
              <option value="open">Open</option>
              <option value="investigating">Investigating</option>
            </Select>
          </Field>
          <Field id="prob-cat" label="Category">
            <Input
              id="prob-cat"
              placeholder="Infrastructure"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="prob-tags" label="Tags" hint="Comma-separated">
            <Input
              id="prob-tags"
              placeholder="energy, transit"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
            />
          </Field>
          <Field id="prob-constraints" label="Constraints" hint="Comma-separated">
            <Input
              id="prob-constraints"
              placeholder="Budget cap, 6 months"
              value={constraints}
              onChange={(event) => setConstraints(event.target.value)}
            />
          </Field>
          <Field id="prob-criteria" label="Objectives" hint="Comma-separated">
            <Input
              id="prob-criteria"
              placeholder="Cut peak load 20%"
              value={successCriteria}
              onChange={(event) => setSuccessCriteria(event.target.value)}
            />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Submitting...' : 'Submit problem'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function ActivityFeed({ items = [], emptyTitle = 'No activity yet' }) {
  if (!items.length) {
    return (
      <EmptyState
        icon={Activity}
        title={emptyTitle}
        description="Workspace mutations, problem updates, evidence uploads, and discussions will appear here as your team works."
      />
    );
  }

  return (
    <ul className="divide-y divide-line">
      {items.map((entry) => (
        <li key={entry.id} className="flex items-start justify-between gap-4 py-3">
          <div className="min-w-0">
            <p className="text-sm leading-5 text-ink">{entry.summary}</p>
            <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-muted">
              {humanizeAction(entry.action)}
              {entry.workspaceName ? ` · ${entry.workspaceName}` : ''}
            </p>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-muted">
            {formatRelativeTime(entry.createdAt)}
          </span>
        </li>
      ))}
    </ul>
  );
}
