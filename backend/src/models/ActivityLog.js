import mongoose from 'mongoose';

const activityLogSchema = new mongoose.Schema(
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
      default: null,
      index: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

activityLogSchema.index({ workspaceId: 1, createdAt: -1 });

activityLogSchema.methods.toSafeJSON = function toSafeJSON() {
  const populated =
    this.actorId && typeof this.actorId === 'object' && this.actorId.fullName;

  return {
    id: String(this._id),
    workspaceId: String(this.workspaceId),
    problemId: this.problemId ? String(this.problemId) : null,
    actor: populated
      ? {
          id: String(this.actorId._id),
          fullName: this.actorId.fullName,
          email: this.actorId.email,
        }
      : { id: String(this.actorId) },
    action: this.action,
    summary: this.summary,
    metadata: this.metadata || {},
    createdAt: this.createdAt,
  };
};

export const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);
