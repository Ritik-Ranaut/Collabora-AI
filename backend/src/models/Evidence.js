import mongoose from 'mongoose';
import {
  CREDIBILITY_STATUS,
  CREDIBILITY_STATUS_LIST,
  EVIDENCE_KIND_LIST,
} from '../constants/workspace.js';

const fileMetaSchema = new mongoose.Schema(
  {
    originalName: { type: String, required: true, maxlength: 255 },
    storedName: { type: String, required: true, maxlength: 180, select: false },
    mimeType: { type: String, required: true, maxlength: 120 },
    sizeBytes: { type: Number, required: true, min: 0 },
    sha256: { type: String, required: true, maxlength: 64 },
  },
  { _id: false },
);

const evidenceSchema = new mongoose.Schema(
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
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    kind: {
      type: String,
      enum: EVIDENCE_KIND_LIST,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 160,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 4000,
      default: '',
    },
    sourceUrl: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    fileMeta: {
      type: fileMetaSchema,
      default: null,
    },
    tags: {
      type: [String],
      default: [],
    },
    credibilityStatus: {
      type: String,
      enum: CREDIBILITY_STATUS_LIST,
      default: CREDIBILITY_STATUS.UNVERIFIED,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

evidenceSchema.index({ workspaceId: 1, problemId: 1, createdAt: -1 });

evidenceSchema.methods.toSafeJSON = function toSafeJSON() {
  const populated =
    this.uploadedBy && typeof this.uploadedBy === 'object' && this.uploadedBy.fullName;

  return {
    id: String(this._id),
    workspaceId: String(this.workspaceId),
    problemId: String(this.problemId),
    uploadedBy: populated
      ? {
          id: String(this.uploadedBy._id),
          fullName: this.uploadedBy.fullName,
          email: this.uploadedBy.email,
        }
      : String(this.uploadedBy),
    kind: this.kind,
    title: this.title,
    description: this.description || '',
    sourceUrl: this.sourceUrl || '',
    file: this.fileMeta
      ? {
          originalName: this.fileMeta.originalName,
          mimeType: this.fileMeta.mimeType,
          sizeBytes: this.fileMeta.sizeBytes,
          sha256: this.fileMeta.sha256,
        }
      : null,
    tags: Array.isArray(this.tags) ? this.tags : [],
    credibilityStatus: this.credibilityStatus,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const Evidence = mongoose.model('Evidence', evidenceSchema);
