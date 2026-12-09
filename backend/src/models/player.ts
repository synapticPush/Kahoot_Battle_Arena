import mongoose, { type InferSchemaType, type Model } from 'mongoose';

const playerSchema = new mongoose.Schema(
  {
    gameId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Game',
      required: true,
    },
    nickname: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 15,
    },
    nicknameKey: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    tokenHash: {
      type: String,
      required: true,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    connected: {
      type: Boolean,
      default: false,
      required: true,
    },
    kicked: {
      type: Boolean,
      default: false,
      required: true,
    },
    nicknameActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    score: {
      type: Number,
      default: 0,
      required: true,
    },
    streak: {
      type: Number,
      default: 0,
      required: true,
    },
    totalResponseMs: {
      type: Number,
      default: 0,
      required: true,
    },
    answers: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

playerSchema.index(
  { gameId: 1, nicknameKey: 1 },
  { unique: true, partialFilterExpression: { nicknameActive: true } },
);
playerSchema.index({ gameId: 1, tokenHash: 1 }, { unique: true });
playerSchema.index({ gameId: 1, score: -1 });

export type PlayerDocument = InferSchemaType<typeof playerSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const PlayerModel: Model<PlayerDocument> =
  (mongoose.models.Player as Model<PlayerDocument> | undefined) ??
  mongoose.model<PlayerDocument>('Player', playerSchema);
