import { useState } from 'react';
import type { GameReport } from '@ps04/contracts';

export function ReportTable({ report }: { report: GameReport }) {
  const [search, setSearch] = useState('');
  const filteredPlayers = report.players.filter((p) =>
    p.nickname.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <section className="card">
      <div className="q-list-header">
        <h2 className="section-heading">Player Breakdown ({report.players.length})</h2>
        <input
          type="search"
          className="input report-search-input"
          placeholder="Filter by nickname..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {filteredPlayers.length === 0 ? (
        <p className="muted-note">No player rows match your filter.</p>
      ) : (
        <div className="table-scroll">
          <table className="report-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Nickname</th>
                <th>Total Score</th>
                <th>Total Time</th>
                {report.questions.map((q) => (
                  <th key={q.questionId} title={q.text}>
                    Q{q.questionIndex + 1}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredPlayers.map((player) => (
                <tr key={player.playerId}>
                  <td>#{player.rank}</td>
                  <td>
                    <strong>{player.nickname}</strong>
                  </td>
                  <td>{player.score.toLocaleString()}</td>
                  <td>{(player.totalResponseMs / 1000).toFixed(1)}s</td>
                  {player.outcomes.map((out) => (
                    <td key={out.questionIndex}>
                      {!out.answered ? (
                        <span className="badge badge-muted">—</span>
                      ) : out.correct === null ? (
                        <span className="badge">Poll</span>
                      ) : out.correct ? (
                        <span className="badge badge-ok">+{out.points}</span>
                      ) : (
                        <span className="badge badge-warn">
                          {out.points > 0 ? `+${out.points}` : '0'}
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
