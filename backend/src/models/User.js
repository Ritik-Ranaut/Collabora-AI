import mongoose from 'mongoose';
import {
  ROLE_LABELS,
  ROLE_LIST,
  ROLES,
  USER_STATUS,
  USER_STATUS_LIST,
} from '../constants/roles.js';

const preferencesSchema = new mongoose.Schema(
  {
    theme: {
      type: String,
      enum: ['system', 'light', 'dark'],
      default: 'system',
    },
    emailNotifications: {
      type: Boolean,
      default: true,
    },
    productUpdates: {
      type: Boolean,
      default: false,
    },
    timezone: {
      type: String,
      trim: true,
      maxlength: 64,
      default: 'UTC',
    },
    language: {
      type: String,
      trim: true,
      maxlength: 12,
      default: 'en',
    },
  },
  { _id: false },
);

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ROLE_LIST,
      default: ROLES.WORKSPACE_MEMBER,
      index: true,
    },
    status: {
      type: String,
      enum: USER_STATUS_LIST,
      default: USER_STATUS.ACTIVE,
      index: true,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerifiedAt: {
      type: Date,
      default: null,
    },
    avatarUrl: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    bio: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    skills: {
      type: [String],
      default: [],
    },
    interests: {
      type: [String],
      default: [],
    },
    professionalRole: {
      type: String,
      trim: true,
      maxlength: 100,
      default: '',
    },
    preferences: {
      type: preferencesSchema,
      default: () => ({}),
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
    passwordChangedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: String(this._id),
    fullName: this.fullName,
    email: this.email,
    role: this.role,
    roleLabel: ROLE_LABELS[this.role] || this.role,
    status: this.status,
    isEmailVerified: Boolean(this.isEmailVerified),
    emailVerifiedAt: this.emailVerifiedAt,
    avatarUrl: this.avatarUrl || '',
    bio: this.bio || '',
    skills: Array.isArray(this.skills) ? this.skills : [],
    interests: Array.isArray(this.interests) ? this.interests : [],
    professionalRole: this.professionalRole || '',
    preferences: {
      theme: this.preferences?.theme || 'system',
      emailNotifications: this.preferences?.emailNotifications ?? true,
      productUpdates: this.preferences?.productUpdates ?? false,
      timezone: this.preferences?.timezone || 'UTC',
      language: this.preferences?.language || 'en',
    },
    lastLoginAt: this.lastLoginAt,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

userSchema.methods.toDirectoryJSON = function toDirectoryJSON() {
  return {
    id: String(this._id),
    fullName: this.fullName,
    email: this.email,
    role: this.role,
    roleLabel: ROLE_LABELS[this.role] || this.role,
    status: this.status,
    isEmailVerified: Boolean(this.isEmailVerified),
    avatarUrl: this.avatarUrl || '',
    professionalRole: this.professionalRole || '',
    lastLoginAt: this.lastLoginAt,
    createdAt: this.createdAt,
  };
};

export const User = mongoose.model('User', userSchema);
