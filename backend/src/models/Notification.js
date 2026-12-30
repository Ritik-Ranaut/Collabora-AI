import mongoose from 'mongoose';

export const NOTIFICATION_TYPES = Object.freeze([
  'mention',
  'comment',
  'reply',
  'evidence',
  'problem',
  'member',
  'solution',
  'approval',
  'task',
  'agent',
  'invitation',
]);

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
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
      default: null,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    body: {
      type: String,
      trim: true,
      maxlength: 400,
      default: '',
    },
    link: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    readAt: {
      type: Date,
      default: null,
      index: true,
    },
    dedupeKey: {
      type: String,
      default: undefined,
      maxlength: 180,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true });

notificationSchema.methods.toSafeJSON = function toSafeJSON() {
  const populatedActor =
    this.actorId && typeof this.actorId === 'object' && this.actorId.fullName;
  const populatedWorkspace =
    this.workspaceId && typeof this.workspaceId === 'object' && this.workspaceId.name;

  return {
    id: String(this._id),
    userId: String(this.userId),
    workspaceId: populatedWorkspace
      ? String(this.workspaceId._id)
      : String(this.workspaceId),
    workspaceName: populatedWorkspace ? this.workspaceId.name : null,
    problemId: this.problemId ? String(this.problemId) : null,
    actor: populatedActor
      ? {
          id: String(this.actorId._id),
          fullName: this.actorId.fullName,
          email: this.actorId.email,
        }
      : null,
    type: this.type,
    title: this.title,
    body: this.body || '',
    link: this.link || '',
    readAt: this.readAt,
    isRead: Boolean(this.readAt),
    createdAt: this.createdAt,
  };
};

export const Notification = mongoose.model('Notification', notificationSchema);
