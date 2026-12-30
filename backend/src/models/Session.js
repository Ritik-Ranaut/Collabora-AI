import mongoose from 'mongoose';

const sessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    refreshTokenHash: {
      type: String,
      required: true,
      index: true,
      select: false,
    },
    previousTokenHash: {
      type: String,
      default: null,
      index: true,
      select: false,
    },
    userAgent: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    deviceLabel: {
      type: String,
      trim: true,
      maxlength: 120,
      default: 'Unknown device',
    },
    ipAddress: {
      type: String,
      trim: true,
      maxlength: 64,
      default: '',
    },
    lastUsedAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
      index: true,
    },
    revokedReason: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ userId: 1, revokedAt: 1, expiresAt: 1 });

sessionSchema.methods.toSafeJSON = function toSafeJSON(currentSessionId = null) {
  return {
    id: String(this._id),
    deviceLabel: this.deviceLabel,
    userAgent: this.userAgent,
    ipAddress: this.ipAddress,
    lastUsedAt: this.lastUsedAt,
    createdAt: this.createdAt,
    expiresAt: this.expiresAt,
    isCurrent: currentSessionId ? String(this._id) === String(currentSessionId) : false,
  };
};

export const Session = mongoose.model('Session', sessionSchema);
