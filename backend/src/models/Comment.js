import mongoose from 'mongoose';

const reactionSchema = new mongoose.Schema(
  {
    emoji: {
      type: String,
      required: true,
      maxlength: 16,
    },
    userIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'User',
      default: [],
    },
  },
  { _id: false },
);

const commentSchema = new mongoose.Schema(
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
    parentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Comment',
      default: null,
      index: true,
    },
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    body: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 4000,
    },
    mentions: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'User',
      default: [],
    },
    reactions: {
      type: [reactionSchema],
      default: [],
    },
    clientEventId: {
      type: String,
      default: undefined,
      maxlength: 120,
    },
    editedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

commentSchema.index({ problemId: 1, createdAt: 1 });
commentSchema.index(
  { problemId: 1, authorId: 1, clientEventId: 1 },
  { unique: true, sparse: true },
);

commentSchema.methods.toSafeJSON = function toSafeJSON() {
  const populatedAuthor =
    this.authorId && typeof this.authorId === 'object' && this.authorId.fullName;

  const mentionList = Array.isArray(this.mentions)
    ? this.mentions.map((entry) =>
        entry && typeof entry === 'object' && entry.fullName
          ? {
              id: String(entry._id),
              fullName: entry.fullName,
              email: entry.email,
            }
          : { id: String(entry) },
      )
    : [];

  return {
    id: String(this._id),
    workspaceId: String(this.workspaceId),
    problemId: String(this.problemId),
    parentId: this.parentId ? String(this.parentId) : null,
    author: populatedAuthor
      ? {
          id: String(this.authorId._id),
          fullName: this.authorId.fullName,
          email: this.authorId.email,
          avatarUrl: this.authorId.avatarUrl || '',
          professionalRole: this.authorId.professionalRole || '',
        }
      : { id: String(this.authorId) },
    body: this.body,
    mentions: mentionList,
    reactions: Array.isArray(this.reactions)
      ? this.reactions
          .filter((item) => item.userIds && item.userIds.length > 0)
          .map((item) => ({
            emoji: item.emoji,
            count: item.userIds.length,
            userIds: item.userIds.map((uid) => String(uid)),
          }))
      : [],
    clientEventId: this.clientEventId || null,
    editedAt: this.editedAt,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const Comment = mongoose.model('Comment', commentSchema);
