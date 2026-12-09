import mongoose, { type InferSchemaType, type Model } from 'mongoose';

export const questionOptionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    text: { type: String, required: true, trim: true, maxlength: 200 },
    isCorrect: { type: Boolean, required: true, default: false },
  },
  { _id: false },
);

export const questionSubSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    type: {
      type: String,
      enum: ['MCQ', 'TRUE_FALSE', 'MULTI_SELECT', 'TYPED_ANSWER', 'POLL'],
      required: true,
    },
    text: { type: String, required: true, trim: true, maxlength: 500 },
    imageUrl: { type: String, default: '' },
    options: { type: [questionOptionSchema], default: [] },
    acceptedAnswers: { type: [String], default: [] },
    timeLimitSec: { type: Number, required: true, min: 5, max: 120, default: 20 },
    multiplier: { type: Number, enum: [0, 1, 2], required: true, default: 1 },
    order: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const quizSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 1000,
    },
    subject: {
      type: String,
      default: 'General',
      trim: true,
      maxlength: 80,
    },
    coverUrl: {
      type: String,
      default: '',
    },
    visibility: {
      type: String,
      enum: ['PRIVATE', 'PUBLIC'],
      default: 'PRIVATE',
      required: true,
    },
    moderationStatus: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
      required: true,
    },
    moderationReason: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    questions: {
      type: [questionSubSchema],
      default: [],
    },
    revision: {
      type: Number,
      default: 1,
      min: 1,
      required: true,
    },
    timesPlayed: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    lastPlayedAt: {
      type: Date,
      default: null,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

quizSchema.index({ ownerId: 1, updatedAt: -1 });
quizSchema.index({ visibility: 1, moderationStatus: 1 });
quizSchema.index({ visibility: 1, moderationStatus: 1, subject: 1 });

export type QuizDocument = InferSchemaType<typeof quizSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const QuizModel: Model<QuizDocument> =
  (mongoose.models.Quiz as Model<QuizDocument> | undefined) ??
  mongoose.model<QuizDocument>('Quiz', quizSchema);
