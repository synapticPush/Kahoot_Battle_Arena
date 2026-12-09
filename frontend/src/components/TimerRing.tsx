import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';

interface TimerRingProps {
  deadlineAt: number;
  totalSec: number;
  serverOffsetMs: number;
  paused: boolean;
  pausedRemainingMs?: number;
  size?: number;
}

export function TimerRing({
  deadlineAt,
  totalSec,
  serverOffsetMs,
  paused,
  pausedRemainingMs = 0,
  size = 84,
}: TimerRingProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (paused) {
      return;
    }

    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 100);
    return () => window.clearInterval(interval);
  }, [deadlineAt, paused]);

  const remainingMs = paused
    ? Math.max(0, pausedRemainingMs)
    : Math.max(0, deadlineAt - (nowMs + serverOffsetMs));

  const totalMs = Math.max(1000, totalSec * 1000);
  const progress = Math.max(0, Math.min(1, remainingMs / totalMs));
  const seconds = Math.ceil(remainingMs / 1000);

  const ringColor = seconds <= 5 ? '#e21b3c' : seconds <= 10 ? '#d89e00' : '#46178f';

  const strokeWidth = 8;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);
  const isUrgent = !paused && seconds > 0 && seconds <= 5;

  return (
    <motion.div
      className="timer-ring"
      style={{ width: size, height: size }}
      aria-label={`Time remaining: ${seconds} seconds`}
      animate={isUrgent ? { scale: [1, 1.1, 1], x: [0, -2, 2, -2, 2, 0] } : { scale: 1, x: 0 }}
      transition={{ duration: 0.55, repeat: isUrgent ? Infinity : 0 }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="#ffffff"
          stroke="#e4e4e7"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={ringColor}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className={`timer-ring-label ${seconds <= 5 ? 'timer-urgent' : ''}`}>{seconds}</span>
    </motion.div>
  );
}
