import type { RequestHandler } from 'express';
import zlib from 'node:zlib';

const DEFAULT_MIN_BYTES = 1024;
const COMPRESSIBLE_CONTENT_TYPE =
  /(?:application\/json|text\/|application\/javascript|image\/svg\+xml)/i;

/**
 * Lightweight gzip response compression middleware using Node's built-in zlib
 * for JSON/text responses above the byte threshold.
 */
export function createGzipCompression(minBytes = DEFAULT_MIN_BYTES): RequestHandler {
  return (req, res, next) => {
    const acceptEncoding = req.headers['accept-encoding'];
    const acceptsGzip = typeof acceptEncoding === 'string' && /\bgzip\b/i.test(acceptEncoding);
    if (!acceptsGzip || req.headers['x-no-compression']) {
      next();
      return;
    }

    const originalSend = res.send.bind(res);

    res.send = ((body?: unknown) => {
      if (res.headersSent || res.getHeader('Content-Encoding')) {
        return originalSend(body);
      }

      if (body === undefined || body === null) {
        return originalSend(body);
      }

      // Express res.json delegates through res.send(string); skip raw non-Buffer objects cleanly
      let buffer: Buffer;
      if (Buffer.isBuffer(body)) {
        buffer = body;
      } else if (typeof body === 'string') {
        buffer = Buffer.from(body, 'utf8');
      } else {
        return originalSend(body);
      }

      const contentType = String(res.getHeader('Content-Type') ?? '');
      if (buffer.byteLength < minBytes || !COMPRESSIBLE_CONTENT_TYPE.test(contentType)) {
        return originalSend(body);
      }

      zlib.gzip(buffer, { level: 6 }, (err, compressed) => {
        if (err || res.headersSent) {
          if (!res.headersSent) {
            originalSend(body);
          }
          return;
        }
        res.removeHeader('Content-Length');
        res.setHeader('Content-Encoding', 'gzip');
        res.vary('Accept-Encoding');
        res.end(compressed);
      });

      return res;
    }) as typeof res.send;

    next();
  };
}
