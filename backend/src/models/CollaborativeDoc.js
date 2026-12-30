import mongoose from 'mongoose';

const collaborativeDocSchema = new mongoose.Schema(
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
    docKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    docType: {
      type: String,
      enum: ['notes', 'idea_board'],
      required: true,
    },
    state: {
      type: Buffer,
      required: true,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    lastEditedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

collaborativeDocSchema.index(
  { workspaceId: 1, problemId: 1, docKey: 1 },
  { unique: true },
);

export const CollaborativeDoc = mongoose.model(
  'CollaborativeDoc',
  collaborativeDocSchema,
);
