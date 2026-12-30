import mongoose from 'mongoose';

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

commentSchema.methods.toSafeJSON = function toSafeJSON() {
  const populated =
    this.authorId && typeof this.authorId === 'object' && this.authorId.fullName;

  return {
    id: String(this._id),
    workspaceId: String(this.workspaceId),
    problemId: String(this.problemId),
    author: populated
      ? {
          id: String(this.authorId._id),
          fullName: this.authorId.fullName,
          email: this.authorId.email,
          avatarUrl: this.authorId.avatarUrl || '',
          professionalRole: this.authorId.professionalRole || '',
        }
      : { id: String(this.authorId) },
    body: this.body,
    editedAt: this.editedAt,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const Comment = mongoose.model('Comment', commentSchema);
