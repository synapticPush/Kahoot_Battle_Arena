import { Router } from 'express';
import {
  ErrorCode,
  type AdmissionState,
  type ApiErrorResponse,
  type ApiSuccessResponse,
  type HealthLiveData,
  type HealthReadinessDetails,
  type HealthReadyData,
  type MongoConnectionState,
} from '@ps04/contracts';
import { getDbStatus } from '../db.js';

export type ReadinessProvider = () => {
  mongo: MongoConnectionState;
  admission: AdmissionState;
};

const defaultReadinessProvider: ReadinessProvider = () => ({
  mongo: getDbStatus().state,
  admission: 'ready',
});

export function createHealthRouter(
  getReadiness: ReadinessProvider = defaultReadinessProvider,
): Router {
  const router = Router();

  router.get('/live', (_req, res) => {
    const payload: ApiSuccessResponse<HealthLiveData> = {
      success: true,
      data: {
        status: 'ok',
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    };
    res.status(200).json(payload);
  });

  router.get('/ready', (_req, res) => {
    const checks: HealthReadinessDetails = getReadiness();
    if (checks.mongo === 'connected' && checks.admission === 'ready') {
      const payload: ApiSuccessResponse<HealthReadyData> = {
        success: true,
        data: {
          status: 'ready',
          checks: {
            mongo: 'connected',
            admission: 'ready',
          },
          timestamp: new Date().toISOString(),
        },
      };
      res.status(200).json(payload);
      return;
    }

    const errorPayload: ApiErrorResponse = {
      success: false,
      error: {
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'Service dependencies are not ready',
        details: checks,
      },
    };
    res.status(503).json(errorPayload);
  });

  return router;
}
