import mongoose from 'mongoose';
import {
  PROBLEM_PRIORITY,
  PROBLEM_PRIORITY_LIST,
  PROBLEM_STATUS,
  PROBLEM_STATUS_LIST,
} from '../constants/workspace.js';

const problemSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      index: true,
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
      minlength: 4,
      maxlength: 160,
    },
    summary: {
      type: String,
      trim: true,
      maxlength: 400,
      default: '',
    },
    description: {
      type: String,
      trim: true,
      maxlength: 8000,
      default: '',
    },
    status: {
      type: String,
      enum: PROBLEM_STATUS_LIST,
      default: PROBLEM_STATUS.OPEN,
      index: true,
    },
    priority: {
      type: String,
      enum: PROBLEM_PRIORITY_LIST,
      default: PROBLEM_PRIORITY.MEDIUM,
      index: true,
    },
    category: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
    },
    tags: {
      type: [String],
      default: [],
    },
    stakeholders: {
      type: [String],
      default: [],
    },
    constraints: {
      type: [String],
      default: [],
    },
    successCriteria: {
      type: [String],
      default: [],
    },
    evidenceCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    commentCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

problemSchema.index({ workspaceId: 1, status: 1, priority: 1, createdAt: -1 });

problemSchema.methods.toSafeJSON = function toSafeJSON() {
  const populated =
    this.createdBy && typeof this.createdBy === 'object' && this.createdBy.fullName;

  return {
    id: String(this._id),
    workspaceId: String(this.workspaceId),
    createdBy: populated
      ? {
          id: String(this.createdBy._id),
          fullName: this.createdBy.fullName,
          email: this.createdBy.email,
          avatarUrl: this.createdBy.avatarUrl || '',
        }
      : String(this.createdBy),
    title: this.title,
    summary: this.summary || '',
    description: this.description || '',
    status: this.status,
    priority: this.priority,
    category: this.category || '',
    tags: Array.isArray(this.tags) ? this.tags : [],
    stakeholders: Array.isArray(this.stakeholders) ? this.stakeholders : [],
    constraints: Array.isArray(this.constraints) ? this.constraints : [],
    successCriteria: Array.isArray(this.successCriteria) ? this.successCriteria : [],
    evidenceCount: this.evidenceCount || 0,
    commentCount: this.commentCount || 0,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const Problem = mongoose.model('Problem', problemSchema);
