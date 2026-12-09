import { Router } from 'express';
import type { ApiSuccessResponse, GameReport } from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { createAuthMiddleware, requireRole } from '../middleware/auth.js';
import { formatGameReportCsv, getGameReport } from '../services/reports.js';

export function createReportsRouter(config: AppConfig): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config);

  router.get('/:id/report', requireAuth, requireRole('HOST', 'ADMIN'), async (req, res, next) => {
    try {
      const data = await getGameReport(req.auth!.userId, String(req.params.id));
      const payload: ApiSuccessResponse<GameReport> = {
        success: true,
        data,
      };
      res.status(200).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get(
    '/:id/report.csv',
    requireAuth,
    requireRole('HOST', 'ADMIN'),
    async (req, res, next) => {
      try {
        const report = await getGameReport(req.auth!.userId, String(req.params.id));
        const csv = formatGameReportCsv(report);
        const safeId = report.game.id.replace(/[^a-zA-Z0-9_-]/g, '');

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="game-${safeId}-report.csv"`);
        res.status(200).send(csv);
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
