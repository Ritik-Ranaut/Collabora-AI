import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  BookOpen,
  Download,
  ExternalLink,
  FileText,
  Link as LinkIcon,
  Search,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { downloadEvidenceFile, fetchKnowledgeEvidence } from '../api/workspaces.js';
import { AlertBanner } from '../components/FormField.jsx';
import {
  Badge,
  Button,
  Card,
  CredibilityBadge,
  EmptyState,
  Input,
  PageHeader,
  Select,
  Skeleton,
} from '../components/ui/primitives.jsx';
import { formatBytes, formatRelativeTime } from '../lib/utils.js';

export function KnowledgeCenterPage() {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [credibilityStatus, setCredibilityStatus] = useState('');

  const query = useQuery({
    queryKey: ['knowledge', 'evidence', { search, kind, credibilityStatus }],
    queryFn: ({ signal }) =>
      fetchKnowledgeEvidence(
        {
          search: search.trim() || undefined,
          kind: kind || undefined,
          credibilityStatus: credibilityStatus || undefined,
        },
        signal,
      ),
  });

  const items = query.data || [];

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-8"
    >
      <PageHeader
        eyebrow="Evidence Repository"
        title="Knowledge Center"
        description="Central library of all uploaded documents, cited URLs, and research notes across your workspaces."
      />

      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
          <Input
            type="search"
            placeholder="Search evidence title, notes, or tags..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pl-9"
          />
        </div>
        <Select
          value={kind}
          onChange={(event) => setKind(event.target.value)}
          className="w-36"
        >
          <option value="">All types</option>
          <option value="file">Documents</option>
          <option value="url">Web links</option>
          <option value="note">Notes</option>
        </Select>
        <Select
          value={credibilityStatus}
          onChange={(event) => setCredibilityStatus(event.target.value)}
          className="w-40"
        >
          <option value="">All verification</option>
          <option value="verified">Verified</option>
          <option value="unverified">Unverified</option>
          <option value="disputed">Disputed</option>
        </Select>
      </div>

      {query.isError ? (
        <AlertBanner tone="error">{query.error?.message}</AlertBanner>
      ) : null}

      {query.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="Knowledge library is empty"
          description="Upload documents or attach citations inside any problem to build your shared evidence base."
        />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <Card
              key={item.id}
              className="flex flex-wrap items-start justify-between gap-4 p-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {item.kind === 'file' ? (
                    <FileText className="h-4 w-4 text-info" />
                  ) : (
                    <LinkIcon className="h-4 w-4 text-accent" />
                  )}
                  <h2 className="text-sm font-semibold text-ink">{item.title}</h2>
                  <CredibilityBadge status={item.credibilityStatus} />
                  <Badge tone="neutral">{item.kind}</Badge>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {item.workspaceName} ·{' '}
                  <Link
                    to={`/workspaces/${item.workspaceId}/problems/${item.problemId}`}
                    className="text-accent hover:underline"
                  >
                    {item.problemTitle}
                  </Link>{' '}
                  · {formatRelativeTime(item.createdAt)}
                  {item.file ? ` · ${formatBytes(item.file.sizeBytes)}` : ''}
                </p>
                {item.description ? (
                  <p className="mt-2 line-clamp-2 text-xs leading-5 text-muted">
                    {item.description}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                {item.kind === 'file' ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      downloadEvidenceFile(
                        item.workspaceId,
                        item.problemId,
                        item.id,
                        item.file?.originalName,
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </Button>
                ) : item.sourceUrl ? (
                  <Button variant="outline" size="sm" asChild>
                    <a href={item.sourceUrl} target="_blank" rel="noreferrer">
                      Open link
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </Button>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}
    </motion.main>
  );
}
