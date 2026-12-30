import { useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Background, Controls, ReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Bot,
  CheckSquare,
  Download,
  ExternalLink,
  FileText,
  Lightbulb,
  Link as LinkIcon,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  createComment,
  createEvidenceJson,
  deleteComment,
  deleteEvidence,
  deleteProblem,
  downloadEvidenceFile,
  fetchComments,
  fetchEvidence,
  fetchProblem,
  fetchWorkspace,
  updateEvidence,
  updateProblem,
  uploadEvidenceFile,
} from '../api/workspaces.js';
import { AlertBanner, Field } from '../components/FormField.jsx';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CredibilityBadge,
  EmptyState,
  Input,
  PriorityBadge,
  ProblemStatusBadge,
  Select,
  Skeleton,
  Textarea,
} from '../components/ui/primitives.jsx';
import { isPlatformAdmin } from '../constants/roles.js';
import {
  formatBytes,
  formatDateTime,
  formatRelativeTime,
  PROBLEM_STATUS_LABELS,
} from '../lib/utils.js';
import { useWorkspaceRealtime } from '../realtime/socket.js';
import { useAuthStore } from '../stores/authStore.js';

function tabClass(active) {
  return `inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors ${
    active
      ? 'border-accent font-medium text-accent'
      : 'border-transparent text-muted hover:text-ink'
  }`;
}

const ANALYSIS_FLOW_NODES = [
  {
    id: 'intake',
    position: { x: 20, y: 80 },
    data: { label: '1. Problem Framing' },
    style: {
      background: 'var(--ui-surface)',
      color: 'var(--ui-ink)',
      border: '1px solid var(--ui-border)',
      borderRadius: 10,
      padding: 10,
      fontSize: 12,
    },
  },
  {
    id: 'evidence',
    position: { x: 220, y: 80 },
    data: { label: '2. Evidence Retrieval' },
    style: {
      background: 'var(--ui-surface)',
      color: 'var(--ui-ink)',
      border: '1px solid var(--ui-border)',
      borderRadius: 10,
      padding: 10,
      fontSize: 12,
    },
  },
  {
    id: 'synthesis',
    position: { x: 430, y: 30 },
    data: { label: '3a. Hypothesis Agent' },
    style: {
      background: 'var(--ui-surface)',
      color: 'var(--ui-ink)',
      border: '1px solid var(--ui-accent)',
      borderRadius: 10,
      padding: 10,
      fontSize: 12,
    },
  },
  {
    id: 'critic',
    position: { x: 430, y: 130 },
    data: { label: '3b. Critique Agent' },
    style: {
      background: 'var(--ui-surface)',
      color: 'var(--ui-ink)',
      border: '1px solid var(--ui-border)',
      borderRadius: 10,
      padding: 10,
      fontSize: 12,
    },
  },
  {
    id: 'review',
    position: { x: 640, y: 80 },
    data: { label: '4. Human Review' },
    style: {
      background: 'var(--ui-surface)',
      color: 'var(--ui-ink)',
      border: '1px solid var(--ui-ok)',
      borderRadius: 10,
      padding: 10,
      fontSize: 12,
    },
  },
];

const ANALYSIS_FLOW_EDGES = [
  { id: 'e1', source: 'intake', target: 'evidence', animated: true },
  { id: 'e2', source: 'evidence', target: 'synthesis' },
  { id: 'e3', source: 'evidence', target: 'critic' },
  { id: 'e4', source: 'synthesis', target: 'review' },
  { id: 'e5', source: 'critic', target: 'review' },
];

export function ProblemDetailPage() {
  const { workspaceId, problemId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const liveConnected = useWorkspaceRealtime(workspaceId);

  const [tab, setTab] = useState('overview');
  const [commentBody, setCommentBody] = useState('');
  const [commentError, setCommentError] = useState('');

  // Upload document state
  const [docTitle, setDocTitle] = useState('');
  const [docDescription, setDocDescription] = useState('');
  const [docFile, setDocFile] = useState(null);
  const [docFeedback, setDocFeedback] = useState(null);

  // Add research (URL / note) state
  const [researchKind, setResearchKind] = useState('url');
  const [researchTitle, setResearchTitle] = useState('');
  const [researchUrl, setResearchUrl] = useState('');
  const [researchDesc, setResearchDesc] = useState('');
  const [researchFeedback, setResearchFeedback] = useState(null);

  // Inline objective/constraint addition
  const [newObjective, setNewObjective] = useState('');
  const [newConstraint, setNewConstraint] = useState('');

  const workspaceQuery = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: ({ signal }) => fetchWorkspace(workspaceId, signal),
  });

  const problemQuery = useQuery({
    queryKey: ['problem', workspaceId, problemId],
    queryFn: ({ signal }) => fetchProblem(workspaceId, problemId, signal),
  });

  const evidenceQuery = useQuery({
    queryKey: ['problem', workspaceId, problemId, 'evidence'],
    queryFn: ({ signal }) => fetchEvidence(workspaceId, problemId, signal),
  });

  const commentsQuery = useQuery({
    queryKey: ['problem', workspaceId, problemId, 'comments'],
    queryFn: ({ signal }) => fetchComments(workspaceId, problemId, signal),
  });

  const problem = problemQuery.data;
  const workspace = workspaceQuery.data;
  const isAdmin = workspace?.myRole === 'admin' || isPlatformAdmin(user?.role);
  const isAuthor =
    (typeof problem?.createdBy === 'object'
      ? problem.createdBy.id
      : problem?.createdBy) === user?.id;
  const canEdit = isAdmin || (workspace?.myRole === 'member' && isAuthor);
  const canContribute = isAdmin || workspace?.myRole === 'member';

  const updateProblemMutation = useMutation({
    mutationFn: (payload) => updateProblem(workspaceId, problemId, payload),
    onSuccess(updated) {
      queryClient.setQueryData(['problem', workspaceId, problemId], updated);
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'problems'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const deleteProblemMutation = useMutation({
    mutationFn: () => deleteProblem(workspaceId, problemId),
    onSuccess() {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'problems'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      navigate(`/workspaces/${workspaceId}`);
    },
  });

  const uploadDocMutation = useMutation({
    mutationFn: (formData) => uploadEvidenceFile(workspaceId, problemId, formData),
    onSuccess() {
      setDocTitle('');
      setDocDescription('');
      setDocFile(null);
      setDocFeedback({ tone: 'success', text: 'Document uploaded and hashed locally.' });
      queryClient.invalidateQueries({
        queryKey: ['problem', workspaceId, problemId, 'evidence'],
      });
      queryClient.invalidateQueries({ queryKey: ['problem', workspaceId, problemId] });
      queryClient.invalidateQueries({ queryKey: ['knowledge', 'evidence'] });
    },
    onError(err) {
      setDocFeedback({ tone: 'error', text: err.message });
    },
  });

  const addResearchMutation = useMutation({
    mutationFn: (payload) => createEvidenceJson(workspaceId, problemId, payload),
    onSuccess() {
      setResearchTitle('');
      setResearchUrl('');
      setResearchDesc('');
      setResearchFeedback({ tone: 'success', text: 'Research item saved.' });
      queryClient.invalidateQueries({
        queryKey: ['problem', workspaceId, problemId, 'evidence'],
      });
      queryClient.invalidateQueries({ queryKey: ['problem', workspaceId, problemId] });
      queryClient.invalidateQueries({ queryKey: ['knowledge', 'evidence'] });
    },
    onError(err) {
      setResearchFeedback({ tone: 'error', text: err.message });
    },
  });

  const credibilityMutation = useMutation({
    mutationFn: ({ evidenceId, credibilityStatus }) =>
      updateEvidence(workspaceId, problemId, evidenceId, { credibilityStatus }),
    onSuccess() {
      queryClient.invalidateQueries({
        queryKey: ['problem', workspaceId, problemId, 'evidence'],
      });
      queryClient.invalidateQueries({ queryKey: ['knowledge', 'evidence'] });
    },
  });

  const deleteEvidenceMutation = useMutation({
    mutationFn: (evidenceId) => deleteEvidence(workspaceId, problemId, evidenceId),
    onSuccess() {
      queryClient.invalidateQueries({
        queryKey: ['problem', workspaceId, problemId, 'evidence'],
      });
      queryClient.invalidateQueries({ queryKey: ['problem', workspaceId, problemId] });
      queryClient.invalidateQueries({ queryKey: ['knowledge', 'evidence'] });
    },
  });

  const commentMutation = useMutation({
    mutationFn: (body) => createComment(workspaceId, problemId, body),
    onSuccess() {
      setCommentBody('');
      setCommentError('');
      queryClient.invalidateQueries({
        queryKey: ['problem', workspaceId, problemId, 'comments'],
      });
      queryClient.invalidateQueries({ queryKey: ['problem', workspaceId, problemId] });
    },
    onError(err) {
      setCommentError(err.message);
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId) => deleteComment(workspaceId, problemId, commentId),
    onSuccess() {
      queryClient.invalidateQueries({
        queryKey: ['problem', workspaceId, problemId, 'comments'],
      });
      queryClient.invalidateQueries({ queryKey: ['problem', workspaceId, problemId] });
    },
  });

  if (problemQuery.isLoading) {
    return (
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-6 lg:px-8">
        <Skeleton className="h-24" />
        <Skeleton className="h-72" />
      </main>
    );
  }

  if (problemQuery.isError || !problem) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12">
        <AlertBanner tone="error">
          {problemQuery.error?.message || 'Problem not found.'}
        </AlertBanner>
      </main>
    );
  }

  const allEvidence = evidenceQuery.data || [];
  const documents = allEvidence.filter((item) => item.kind === 'file');
  const researchItems = allEvidence.filter((item) => item.kind !== 'file');
  const comments = commentsQuery.data || [];

  function handleUploadSubmit(event) {
    event.preventDefault();
    setDocFeedback(null);
    if (!docFile) {
      setDocFeedback({ tone: 'error', text: 'Select a file to upload.' });
      return;
    }
    const formData = new FormData();
    formData.append('file', docFile);
    formData.append('title', docTitle.trim() || docFile.name);
    if (docDescription.trim()) formData.append('description', docDescription.trim());
    uploadDocMutation.mutate(formData);
  }

  function handleResearchSubmit(event) {
    event.preventDefault();
    setResearchFeedback(null);
    addResearchMutation.mutate({
      kind: researchKind,
      title: researchTitle.trim(),
      sourceUrl: researchKind === 'url' ? researchUrl.trim() : undefined,
      description: researchDesc.trim(),
    });
  }

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-8"
    >
      {/* Breadcrumb & Header */}
      <div className="space-y-3 border-b border-line pb-5">
        <Link
          to={`/workspaces/${workspaceId}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-accent"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to {workspace?.name || 'workspace'}
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <ProblemStatusBadge status={problem.status} />
              <PriorityBadge priority={problem.priority} />
              {problem.category ? <Badge tone="neutral">{problem.category}</Badge> : null}
              <Badge tone={liveConnected ? 'ok' : 'neutral'}>
                {liveConnected ? (
                  <>
                    <Wifi className="h-3 w-3" /> Live
                  </>
                ) : (
                  <>
                    <WifiOff className="h-3 w-3" /> Standard
                  </>
                )}
              </Badge>
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
              {problem.title}
            </h1>
            {problem.summary ? (
              <p className="mt-1 max-w-3xl text-sm text-muted">{problem.summary}</p>
            ) : null}
          </div>

          {canEdit ? (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Update status"
                value={problem.status}
                onChange={(event) =>
                  updateProblemMutation.mutate({ status: event.target.value })
                }
                className="h-8 w-40 text-xs"
              >
                {Object.entries(PROBLEM_STATUS_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Update priority"
                value={problem.priority}
                onChange={(event) =>
                  updateProblemMutation.mutate({ priority: event.target.value })
                }
                className="h-8 w-32 text-xs"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </Select>
              <Button
                variant="destructive"
                size="sm"
                disabled={deleteProblemMutation.isPending}
                onClick={() => deleteProblemMutation.mutate()}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {/* 9 Structured Sections */}
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List className="flex overflow-x-auto border-b border-line">
          <Tabs.Trigger value="overview" className={tabClass(tab === 'overview')}>
            Overview
          </Tabs.Trigger>
          <Tabs.Trigger value="objectives" className={tabClass(tab === 'objectives')}>
            Objectives ({problem.successCriteria.length})
          </Tabs.Trigger>
          <Tabs.Trigger value="constraints" className={tabClass(tab === 'constraints')}>
            Constraints ({problem.constraints.length})
          </Tabs.Trigger>
          <Tabs.Trigger value="documents" className={tabClass(tab === 'documents')}>
            <FileText className="h-3.5 w-3.5" />
            Documents ({documents.length})
          </Tabs.Trigger>
          <Tabs.Trigger value="research" className={tabClass(tab === 'research')}>
            <LinkIcon className="h-3.5 w-3.5" />
            Research ({researchItems.length})
          </Tabs.Trigger>
          <Tabs.Trigger value="ai" className={tabClass(tab === 'ai')}>
            <Bot className="h-3.5 w-3.5" />
            AI Analysis
          </Tabs.Trigger>
          <Tabs.Trigger value="discussions" className={tabClass(tab === 'discussions')}>
            <MessageSquare className="h-3.5 w-3.5" />
            Discussions ({comments.length})
          </Tabs.Trigger>
          <Tabs.Trigger value="solutions" className={tabClass(tab === 'solutions')}>
            <Lightbulb className="h-3.5 w-3.5" />
            Solutions
          </Tabs.Trigger>
          <Tabs.Trigger value="execution" className={tabClass(tab === 'execution')}>
            <CheckSquare className="h-3.5 w-3.5" />
            Execution
          </Tabs.Trigger>
        </Tabs.List>

        {/* Overview */}
        <Tabs.Content value="overview" className="mt-6 grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Problem brief</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="whitespace-pre-wrap text-sm leading-6 text-ink">
                {problem.description ||
                  'No detailed description has been added yet. Add context so teammates and workflows share a common baseline.'}
              </p>
              {problem.tags.length > 0 ? (
                <div className="flex flex-wrap gap-2 pt-2">
                  {problem.tags.map((tag) => (
                    <Badge key={tag} tone="neutral">
                      #{tag}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Metadata</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-muted">Submitted by</span>
                <span className="font-medium text-ink">
                  {typeof problem.createdBy === 'object'
                    ? problem.createdBy.fullName
                    : 'Member'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Created</span>
                <span className="text-ink">{formatDateTime(problem.createdAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Updated</span>
                <span className="text-ink">{formatRelativeTime(problem.updatedAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Documents</span>
                <span className="text-ink">{documents.length}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Research items</span>
                <span className="text-ink">{researchItems.length}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Stakeholders</span>
                <span className="text-right text-ink">
                  {problem.stakeholders.length > 0
                    ? problem.stakeholders.join(', ')
                    : 'None listed'}
                </span>
              </div>
            </CardContent>
          </Card>
        </Tabs.Content>

        {/* Objectives */}
        <Tabs.Content value="objectives" className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle>Success criteria & objectives</CardTitle>
              <CardDescription>
                Measurable outcomes that define a successful solution to this problem.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {problem.successCriteria.length === 0 ? (
                <p className="text-sm text-muted">No objectives defined yet.</p>
              ) : (
                <ul className="space-y-2">
                  {problem.successCriteria.map((item) => (
                    <li
                      key={item}
                      className="flex items-center justify-between gap-3 rounded-lg border border-line bg-paper/50 px-3.5 py-2.5 text-sm text-ink"
                    >
                      <span>{item}</span>
                      {canEdit ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Remove objective"
                          onClick={() =>
                            updateProblemMutation.mutate({
                              successCriteria: problem.successCriteria.filter(
                                (x) => x !== item,
                              ),
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {canEdit ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!newObjective.trim()) return;
                    updateProblemMutation.mutate({
                      successCriteria: [...problem.successCriteria, newObjective.trim()],
                    });
                    setNewObjective('');
                  }}
                  className="flex gap-2 pt-2"
                >
                  <Input
                    placeholder="Add measurable objective..."
                    value={newObjective}
                    onChange={(event) => setNewObjective(event.target.value)}
                  />
                  <Button type="submit">
                    <Plus className="h-4 w-4" />
                    Add
                  </Button>
                </form>
              ) : null}
            </CardContent>
          </Card>
        </Tabs.Content>

        {/* Constraints */}
        <Tabs.Content value="constraints" className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle>Constraints & boundaries</CardTitle>
              <CardDescription>
                Budget, timeline, policy, technical, or ethical constraints to respect.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {problem.constraints.length === 0 ? (
                <p className="text-sm text-muted">No constraints listed yet.</p>
              ) : (
                <ul className="space-y-2">
                  {problem.constraints.map((item) => (
                    <li
                      key={item}
                      className="flex items-center justify-between gap-3 rounded-lg border border-line bg-paper/50 px-3.5 py-2.5 text-sm text-ink"
                    >
                      <span>{item}</span>
                      {canEdit ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Remove constraint"
                          onClick={() =>
                            updateProblemMutation.mutate({
                              constraints: problem.constraints.filter((x) => x !== item),
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {canEdit ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!newConstraint.trim()) return;
                    updateProblemMutation.mutate({
                      constraints: [...problem.constraints, newConstraint.trim()],
                    });
                    setNewConstraint('');
                  }}
                  className="flex gap-2 pt-2"
                >
                  <Input
                    placeholder="Add constraint..."
                    value={newConstraint}
                    onChange={(event) => setNewConstraint(event.target.value)}
                  />
                  <Button type="submit">
                    <Plus className="h-4 w-4" />
                    Add
                  </Button>
                </form>
              ) : null}
            </CardContent>
          </Card>
        </Tabs.Content>

        {/* Documents */}
        <Tabs.Content value="documents" className="mt-6 space-y-5">
          {canContribute ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Upload className="h-4 w-4 text-accent" />
                  Upload document
                </CardTitle>
                <CardDescription>
                  Stored locally with SHA-256 integrity hashing (no paid cloud storage).
                  PDF, TXT, MD, CSV, JSON, PNG, JPG, WEBP up to 10 MB.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {docFeedback ? (
                  <div className="mb-4">
                    <AlertBanner tone={docFeedback.tone}>{docFeedback.text}</AlertBanner>
                  </div>
                ) : null}
                <form onSubmit={handleUploadSubmit} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field id="doc-title" label="Document title">
                      <Input
                        id="doc-title"
                        placeholder="Transit energy audit 2025"
                        value={docTitle}
                        onChange={(event) => setDocTitle(event.target.value)}
                      />
                    </Field>
                    <Field id="doc-file" label="File">
                      <Input
                        id="doc-file"
                        type="file"
                        accept=".pdf,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.webp"
                        onChange={(event) => setDocFile(event.target.files?.[0] || null)}
                      />
                    </Field>
                  </div>
                  <Field id="doc-desc" label="Notes">
                    <Input
                      id="doc-desc"
                      placeholder="Key context or section references"
                      value={docDescription}
                      onChange={(event) => setDocDescription(event.target.value)}
                    />
                  </Field>
                  <Button type="submit" disabled={uploadDocMutation.isPending}>
                    <Upload className="h-4 w-4" />
                    {uploadDocMutation.isPending ? 'Uploading...' : 'Upload document'}
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {documents.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No documents uploaded yet"
              description="Attach datasets, PDFs, reports, or diagrams to ground discussions and AI analysis."
            />
          ) : (
            <div className="space-y-2.5">
              {documents.map((doc) => (
                <Card
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-4 p-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-ink">{doc.title}</p>
                      <CredibilityBadge status={doc.credibilityStatus} />
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-muted">
                      {doc.file?.originalName} · {formatBytes(doc.file?.sizeBytes)} ·{' '}
                      {formatRelativeTime(doc.createdAt)}
                    </p>
                    {doc.description ? (
                      <p className="mt-1 text-xs text-muted">{doc.description}</p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    {canContribute ? (
                      <Select
                        aria-label="Credibility status"
                        value={doc.credibilityStatus}
                        onChange={(event) =>
                          credibilityMutation.mutate({
                            evidenceId: doc.id,
                            credibilityStatus: event.target.value,
                          })
                        }
                        className="h-8 w-28 text-xs"
                      >
                        <option value="unverified">Unverified</option>
                        <option value="verified">Verified</option>
                        <option value="disputed">Disputed</option>
                      </Select>
                    ) : null}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        downloadEvidenceFile(
                          workspaceId,
                          problemId,
                          doc.id,
                          doc.file?.originalName,
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </Button>
                    {isAdmin || doc.uploadedBy?.id === user?.id ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Delete document"
                        onClick={() => deleteEvidenceMutation.mutate(doc.id)}
                      >
                        <Trash2 className="h-4 w-4 text-muted hover:text-down" />
                      </Button>
                    ) : null}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </Tabs.Content>

        {/* Research (URLs & Notes) */}
        <Tabs.Content value="research" className="mt-6 space-y-5">
          {canContribute ? (
            <Card>
              <CardHeader>
                <CardTitle>Add research source or note</CardTitle>
              </CardHeader>
              <CardContent>
                {researchFeedback ? (
                  <div className="mb-4">
                    <AlertBanner tone={researchFeedback.tone}>
                      {researchFeedback.text}
                    </AlertBanner>
                  </div>
                ) : null}
                <form onSubmit={handleResearchSubmit} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field id="res-kind" label="Type">
                      <Select
                        id="res-kind"
                        value={researchKind}
                        onChange={(event) => setResearchKind(event.target.value)}
                      >
                        <option value="url">Web source (URL)</option>
                        <option value="note">Research note</option>
                      </Select>
                    </Field>
                    <div className="sm:col-span-2">
                      <Field id="res-title" label="Title">
                        <Input
                          id="res-title"
                          required
                          placeholder="IPCC Urban Systems Summary"
                          value={researchTitle}
                          onChange={(event) => setResearchTitle(event.target.value)}
                        />
                      </Field>
                    </div>
                  </div>
                  {researchKind === 'url' ? (
                    <Field id="res-url" label="Source URL">
                      <Input
                        id="res-url"
                        type="url"
                        required
                        placeholder="https://example.org/report"
                        value={researchUrl}
                        onChange={(event) => setResearchUrl(event.target.value)}
                      />
                    </Field>
                  ) : null}
                  <Field id="res-desc" label="Summary / key excerpt">
                    <Textarea
                      id="res-desc"
                      rows={3}
                      value={researchDesc}
                      onChange={(event) => setResearchDesc(event.target.value)}
                      placeholder="Summarize the evidence and how it relates to the problem."
                    />
                  </Field>
                  <Button type="submit" disabled={addResearchMutation.isPending}>
                    <Plus className="h-4 w-4" />
                    {addResearchMutation.isPending ? 'Saving...' : 'Save research item'}
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {researchItems.length === 0 ? (
            <EmptyState
              icon={LinkIcon}
              title="No research sources added"
              description="Collect links, citations, and structured observations for evidence review."
            />
          ) : (
            <div className="space-y-2.5">
              {researchItems.map((item) => (
                <Card key={item.id} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-ink">{item.title}</p>
                        <CredibilityBadge status={item.credibilityStatus} />
                        <Badge tone="neutral">{item.kind}</Badge>
                      </div>
                      {item.sourceUrl ? (
                        <a
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-xs text-accent hover:underline"
                        >
                          {item.sourceUrl}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}
                      {item.description ? (
                        <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted">
                          {item.description}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2">
                      {canContribute ? (
                        <Select
                          aria-label="Credibility status"
                          value={item.credibilityStatus}
                          onChange={(event) =>
                            credibilityMutation.mutate({
                              evidenceId: item.id,
                              credibilityStatus: event.target.value,
                            })
                          }
                          className="h-8 w-28 text-xs"
                        >
                          <option value="unverified">Unverified</option>
                          <option value="verified">Verified</option>
                          <option value="disputed">Disputed</option>
                        </Select>
                      ) : null}
                      {isAdmin || item.uploadedBy?.id === user?.id ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Delete research item"
                          onClick={() => deleteEvidenceMutation.mutate(item.id)}
                        >
                          <Trash2 className="h-4 w-4 text-muted hover:text-down" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </Tabs.Content>

        {/* AI Analysis */}
        <Tabs.Content value="ai" className="mt-6 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>AI workflow pipeline blueprint</CardTitle>
              <CardDescription>
                No automated analysis run has executed for this problem yet. The FastAPI
                LangGraph runtime with MongoDB checkpointing is online and ready for the
                AI workflow phase.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-64 overflow-hidden rounded-lg border border-line bg-paper/60">
                <ReactFlow
                  nodes={ANALYSIS_FLOW_NODES}
                  edges={ANALYSIS_FLOW_EDGES}
                  fitView
                  nodesDraggable={false}
                  nodesConnectable={false}
                  elementsSelectable={false}
                >
                  <Background gap={16} size={1} />
                  <Controls showInteractive={false} />
                </ReactFlow>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted">
                  Ready inputs: {documents.length} document(s), {researchItems.length}{' '}
                  research source(s), {problem.successCriteria.length} objective(s),{' '}
                  {problem.constraints.length} constraint(s).
                </p>
                <Button variant="outline" size="sm" asChild>
                  <Link to="/agents">Open Agent Control Room</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </Tabs.Content>

        {/* Discussions */}
        <Tabs.Content value="discussions" className="mt-6 space-y-5">
          {canContribute ? (
            <Card className="p-4">
              {commentError ? (
                <div className="mb-3">
                  <AlertBanner tone="error">{commentError}</AlertBanner>
                </div>
              ) : null}
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!commentBody.trim()) return;
                  commentMutation.mutate(commentBody.trim());
                }}
                className="space-y-3"
              >
                <Textarea
                  rows={3}
                  placeholder="Share analysis, question assumptions, or reference uploaded evidence..."
                  value={commentBody}
                  onChange={(event) => setCommentBody(event.target.value)}
                />
                <div className="flex justify-end">
                  <Button type="submit" disabled={commentMutation.isPending}>
                    <Send className="h-3.5 w-3.5" />
                    {commentMutation.isPending ? 'Posting...' : 'Post comment'}
                  </Button>
                </div>
              </form>
            </Card>
          ) : null}

          {comments.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title="No discussion yet"
              description="Start the conversation — updates persist in MongoDB and broadcast real-time hints to teammates."
            />
          ) : (
            <div className="space-y-3">
              {comments.map((comment) => (
                <Card key={comment.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-ink">
                        {comment.author?.fullName || 'Member'}
                      </p>
                      <p className="font-mono text-[11px] text-muted">
                        {formatRelativeTime(comment.createdAt)}
                        {comment.editedAt ? ' · edited' : ''}
                      </p>
                    </div>
                    {isAdmin || comment.author?.id === user?.id ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Delete comment"
                        onClick={() => deleteCommentMutation.mutate(comment.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-muted hover:text-down" />
                      </Button>
                    ) : null}
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-ink">
                    {comment.body}
                  </p>
                </Card>
              ))}
            </div>
          )}
        </Tabs.Content>

        {/* Solutions */}
        <Tabs.Content value="solutions" className="mt-6">
          <EmptyState
            icon={Lightbulb}
            title="Solution synthesis & review coming next"
            description="Structured solution proposals, trade-off scoring, and human approval decisions will attach directly to this problem."
          />
        </Tabs.Content>

        {/* Execution */}
        <Tabs.Content value="execution" className="mt-6">
          <EmptyState
            icon={CheckSquare}
            title="Execution tracking not started"
            description="Once solutions are approved, action items, owners, and real-world outcome metrics will be tracked here."
          />
        </Tabs.Content>
      </Tabs.Root>
    </motion.main>
  );
}
