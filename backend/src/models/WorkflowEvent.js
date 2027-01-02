import mongoose from 'mongoose';

const workflowEventSchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    seq: {
      type: Number,
      required: true,
    },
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
    workflowId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WorkflowRun',
      required: true,
      index: true,
    },
    agentId: {
      type: String,
      default: null,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
    },
    timestamp: {
      type: Date,
      default: Date.now,
      required: true,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true },
);

workflowEventSchema.index({ workflowId: 1, seq: 1 }, { unique: true });
workflowEventSchema.index({ workspaceId: 1, timestamp: -1 });

export const WorkflowEvent = mongoose.model('WorkflowEvent', workflowEventSchema);
