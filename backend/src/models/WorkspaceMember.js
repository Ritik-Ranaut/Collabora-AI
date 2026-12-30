import mongoose from 'mongoose';
import { WORKSPACE_ROLE_LIST, WORKSPACE_ROLES } from '../constants/workspace.js';

const workspaceMemberSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: WORKSPACE_ROLE_LIST,
      default: WORKSPACE_ROLES.MEMBER,
      required: true,
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

workspaceMemberSchema.index({ workspaceId: 1, userId: 1 }, { unique: true });

workspaceMemberSchema.methods.toSafeJSON = function toSafeJSON() {
  const populated = this.userId && typeof this.userId === 'object' && this.userId.email;
  return {
    id: String(this._id),
    workspaceId: String(this.workspaceId),
    userId: populated ? String(this.userId._id) : String(this.userId),
    role: this.role,
    joinedAt: this.joinedAt,
    user: populated
      ? {
          id: String(this.userId._id),
          fullName: this.userId.fullName,
          email: this.userId.email,
          avatarUrl: this.userId.avatarUrl || '',
          professionalRole: this.userId.professionalRole || '',
          status: this.userId.status,
        }
      : null,
  };
};

export const WorkspaceMember = mongoose.model('WorkspaceMember', workspaceMemberSchema);
