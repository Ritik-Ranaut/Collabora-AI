import mongoose from 'mongoose';

const socketEventReceiptSchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      required: true,
      unique: true,
      maxlength: 160,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    eventType: {
      type: String,
      required: true,
      maxlength: 80,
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

socketEventReceiptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SocketEventReceipt = mongoose.model(
  'SocketEventReceipt',
  socketEventReceiptSchema,
);
