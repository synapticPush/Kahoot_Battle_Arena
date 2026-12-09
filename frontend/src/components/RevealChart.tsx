import type { QuestionRevealPayload } from '@ps04/contracts';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export function RevealChart({ reveal }: { reveal: QuestionRevealPayload }) {
  const accuracyPct =
    reveal.totalEligible > 0 ? Math.round((reveal.correctCount / reveal.totalEligible) * 100) : 0;

  return (
    <section className="card reveal-card">
      <div className="q-list-header">
        <h2 className="section-heading">Answer Distribution</h2>
        <div className="button-row">
          <span className="badge badge-muted">
            Answered: {reveal.totalAnswered}/{reveal.totalEligible}
          </span>
          {reveal.type !== 'POLL' && (
            <span className="badge badge-ok">
              Correct: {reveal.correctCount}/{reveal.totalEligible} ({accuracyPct}%)
            </span>
          )}
        </div>
      </div>

      {reveal.type === 'TYPED_ANSWER' ? (
        <div className="typed-reveal-box">
          <p className="field-label">Accepted Answers:</p>
          <div className="button-row">
            {reveal.acceptedAnswers.map((ans, idx) => (
              <span key={idx} className="badge badge-ok">
                {ans}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart
              data={reveal.distribution}
              margin={{ top: 12, right: 16, left: 0, bottom: 12 }}
            >
              <XAxis
                dataKey="text"
                interval={0}
                tick={{ fill: '#18181b', fontSize: 13, fontWeight: 700 }}
                stroke="#d4d4d8"
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: '#52525b', fontSize: 13, fontWeight: 600 }}
                stroke="#d4d4d8"
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#ffffff',
                  borderColor: '#d4d4d8',
                  borderRadius: '10px',
                  color: '#18181b',
                  fontWeight: 700,
                }}
              />
              <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                {reveal.distribution.map((entry) => (
                  <Cell
                    key={entry.optionId}
                    fill={
                      reveal.type === 'POLL' ? '#1368ce' : entry.isCorrect ? '#26890c' : '#cbd5e1'
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
