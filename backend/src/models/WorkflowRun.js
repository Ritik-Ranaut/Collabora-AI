import mongoose from 'mongoose';

const workflowRunSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      index: true,
    },
    problemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Problem',
      required: true,
      index: true,
    },
    threadId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    status: {
      type: String,
      enum: [
        'queued',
        'running',
        'paused',
        'awaiting_approval',
        'completed',
        'rejected',
        'cancelled',
        'failed',
      ],
      default: 'queued',
      index: true,
    },
    provider: {
      type: String,
      default: null,
    },
    model: {
      type: String,
      default: null,
    },
    maxResearchIterations: {
      type: Number,
      default: 2,
    },
    maxRevisions: {
      type: Number,
      default: 1,
    },
    currentNode: {
      type: String,
      default: null,
    },
    progress: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    topology: {
      type: mongoose.Schema.Types.Mixed,
      default: { nodes: [], edges: [] },
    },
    nodeStates: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    problemSnapshot: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    rawCsvData: {
      type: String,
      default: null,
      select: false,
    },
    csvFilename: {
      type: String,
      default: null,
    },
    problemAnalysis: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    researchFindings: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    evidenceRefs: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    dataAnalysis: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    aggregatedFindings: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    assumptions: {
      type: [String],
      default: [],
    },
    reviewerFeedback: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    risks: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    proposedSolutions: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    approval: {
      type: mongoose.Schema.Types.Mixed,
      default: { status: 'pending' },
    },
    pendingApproval: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    finalResult: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    executionHistory: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    errors: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    researchIteration: {
      type: Number,
      default: 0,
    },
    revisionIteration: {
      type: Number,
      default: 0,
    },
    retryCount: {
      type: Number,
      default: 0,
    },
    lastSeq: {
      type: Number,
      default: 0,
    },
    pauseRequested: {
      type: Boolean,
      default: false,
    },
    cancelRequested: {
      type: Boolean,
      default: false,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    pausedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    lastActivityAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true, suppressReservedKeysWarning: true },
);

workflowRunSchema.index({ workspaceId: 1, createdAt: -1 });
workflowRunSchema.index({ workspaceId: 1, problemId: 1, createdAt: -1 });

export const WorkflowRun = mongoose.model('WorkflowRun', workflowRunSchema);
