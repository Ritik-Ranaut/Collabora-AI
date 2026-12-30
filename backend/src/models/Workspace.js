import mongoose from 'mongoose';
import { WORKSPACE_DOMAINS, WORKSPACE_STATUS } from '../constants/workspace.js';

const workspaceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 120,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 600,
      default: '',
    },
    domain: {
      type: String,
      enum: WORKSPACE_DOMAINS,
      default: 'other',
      index: true,
    },
    visibility: {
      type: String,
      enum: ['private', 'invite_only'],
      default: 'invite_only',
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(WORKSPACE_STATUS),
      default: WORKSPACE_STATUS.ACTIVE,
      index: true,
    },
    memberCount: {
      type: Number,
      default: 1,
      min: 0,
    },
    problemCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    settings: {
      allowMemberInvites: {
        type: Boolean,
        default: false,
      },
      defaultMemberRole: {
        type: String,
        enum: ['member', 'viewer'],
        default: 'member',
      },
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

workspaceSchema.methods.toSafeJSON = function toSafeJSON(myRole = null) {
  return {
    id: String(this._id),
    name: this.name,
    slug: this.slug,
    description: this.description || '',
    domain: this.domain,
    visibility: this.visibility,
    ownerId: String(this.ownerId?._id || this.ownerId),
    status: this.status,
    memberCount: this.memberCount,
    problemCount: this.problemCount,
    settings: {
      allowMemberInvites: Boolean(this.settings?.allowMemberInvites),
      defaultMemberRole: this.settings?.defaultMemberRole || 'member',
    },
    myRole,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const Workspace = mongoose.model('Workspace', workspaceSchema);
