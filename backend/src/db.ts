import mongoose from 'mongoose';
import type { MongoConnectionState } from '@ps04/contracts';

const READY_STATE_MAP: Record<number, MongoConnectionState> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export function getDbStatus(): { state: MongoConnectionState; ready: boolean } {
  const state = READY_STATE_MAP[mongoose.connection.readyState] ?? 'disconnected';
  return {
    state,
    ready: state === 'connected',
  };
}

export async function connectDb(uri: string): Promise<void> {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: 10,
  });
}

export async function disconnectDb(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
