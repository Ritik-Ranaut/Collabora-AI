import mongoose from 'mongoose';
import {
  INVITATION_STATUS,
  WORKSPACE_ROLE_LIST,
  WORKSPACE_ROLES,
} from '../constants/workspace.js';

const workspaceInvitationSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    role: {
      type: String,
      enum: WORKSPACE_ROLE_LIST,
      default: WORKSPACE_ROLES.MEMBER,
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
    },
    status: {
      type: String,
      enum: Object.values(INVITATION_STATUS),
      default: INVITATION_STATUS.PENDING,
      index: true,
    },
    acceptedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

workspaceInvitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
workspaceInvitationSchema.index({ workspaceId: 1, email: 1, status: 1 });

workspaceInvitationSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: String(this._id),
    workspaceId: String(this.workspaceId),
    email: this.email,
    role: this.role,
    status: this.status,
    expiresAt: this.expiresAt,
    createdAt: this.createdAt,
  };
};

export const WorkspaceInvitation = mongoose.model(
  'WorkspaceInvitation',
  workspaceInvitationSchema,
);
