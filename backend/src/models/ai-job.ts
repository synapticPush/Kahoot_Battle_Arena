import mongoose, { type InferSchemaType, type Model } from 'mongoose';
import { questionSubSchema } from './quiz.js';

const aiJobSchema = new mongoose.Schema(
  {
    hostId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    source: {
      type: String,
      enum: ['TOPIC', 'PDF'],
      required: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'READY_FOR_REVIEW', 'FAILED'],
      default: 'PENDING',
      required: true,
    },
    count: {
      type: Number,
      required: true,
      min: 1,
      max: 20,
    },
    types: {
      type: [String],
      required: true,
    },
    difficulty: {
      type: String,
      enum: ['EASY', 'MEDIUM', 'HARD'],
      required: true,
    },
    draftQuestions: {
      type: [questionSubSchema],
      default: [],
    },
    errorCode: {
      type: String,
      default: null,
    },
    tokensUsed: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  },
);

aiJobSchema.index({ hostId: 1, createdAt: -1 });

export type AiJobDocument = InferSchemaType<typeof aiJobSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const AiJobModel: Model<AiJobDocument> =
  (mongoose.models.AiJob as Model<AiJobDocument> | undefined) ??
  mongoose.model<AiJobDocument>('AiJob', aiJobSchema);
