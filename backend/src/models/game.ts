import mongoose, { type InferSchemaType, type Model } from 'mongoose';
import { questionSubSchema } from './quiz.js';

const quizSnapshotSchema = new mongoose.Schema(
  {
    quizId: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, default: '' },
    subject: { type: String, default: 'General' },
    coverUrl: { type: String, default: '' },
    revision: { type: Number, required: true },
    questions: { type: [questionSubSchema], required: true },
  },
  { _id: false },
);

const gameSchema = new mongoose.Schema(
  {
    quizId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quiz',
      required: true,
    },
    hostId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    pin: {
      type: String,
      required: true,
      match: /^\d{6}$/,
    },
    active: {
      type: Boolean,
      default: true,
      required: true,
    },
    locked: {
      type: Boolean,
      default: false,
      required: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'ENDED', 'INTERRUPTED'],
      default: 'ACTIVE',
      required: true,
    },
    phase: {
      type: String,
      enum: ['LOBBY', 'QUESTION', 'REVEAL', 'LEADERBOARD', 'PODIUM', 'ENDED'],
      default: 'LOBBY',
      required: true,
    },
    currentIndex: {
      type: Number,
      default: -1,
      required: true,
    },
    quizSnapshot: {
      type: quizSnapshotSchema,
      required: true,
    },
    completedRounds: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    startedAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    endReason: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

gameSchema.index({ pin: 1 }, { unique: true, partialFilterExpression: { active: true } });
gameSchema.index({ hostId: 1, createdAt: -1 });

export type GameDocument = InferSchemaType<typeof gameSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const GameModel: Model<GameDocument> =
  (mongoose.models.Game as Model<GameDocument> | undefined) ??
  mongoose.model<GameDocument>('Game', gameSchema);
