package postgres

import (
	"context"
	"fmt"
	"time"

	"github.com/pavel-cpp/tip_website/backend/internal/domain"
)

// statsDays is how many recorded days the statistics return.
const statsDays = 30

// StatsRepo reads project statistics.
type StatsRepo struct{ db DBTX }

// NewStatsRepo returns a repository over the pool.
func NewStatsRepo(db DBTX) *StatsRepo { return &StatsRepo{db: db} }

// RecordDays counts the filled rows of every ended day without a record. Shifting Moscow time by seven hours
// turns the 17:00 cut into a plain date boundary (domain.StatsClosedDay).
func (r *StatsRepo) RecordDays(ctx context.Context, lastDay time.Time) error {
	_, err := Querier(ctx, r.db).ExecContext(ctx, `
		INSERT INTO project_daily_stats (project_id, day, filled)
		SELECT project_id, (filled_at AT TIME ZONE 'Europe/Moscow' + interval '7 hours')::date AS d, count(*)
		FROM participants
		WHERE filled_at IS NOT NULL
		  AND (filled_at AT TIME ZONE 'Europe/Moscow' + interval '7 hours')::date <= $1::date
		GROUP BY project_id, d
		ON CONFLICT (project_id, day) DO NOTHING`, lastDay.Format(time.DateOnly))
	if err != nil {
		return fmt.Errorf("insert daily statistics: %w", err)
	}
	return nil
}

// Stats returns the totals, the last recorded days (empty days as zeros), the running day and the per-user counts.
func (r *StatsRepo) Stats(ctx context.Context, projectID string, lastDay time.Time) (domain.ProjectStats, error) {
	q := Querier(ctx, r.db)
	st := domain.ProjectStats{Days: []domain.DayStat{}, Users: []domain.UserStat{}}
	err := q.QueryRowContext(ctx, `
		SELECT count(*), count(*) FILTER (WHERE name <> '' OR phone <> '') FROM participants WHERE project_id = $1`,
		projectID).Scan(&st.Total, &st.Filled)
	if err != nil {
		return st, fmt.Errorf("count tickets: %w", err)
	}

	st.Current.Day = lastDay.AddDate(0, 0, 1)
	err = q.QueryRowContext(ctx, `
		SELECT
			(SELECT count(*) FROM participants WHERE project_id = $1 AND filled_at IS NOT NULL
				AND (filled_at AT TIME ZONE 'Europe/Moscow' + interval '7 hours')::date > $2::date),
			(SELECT COALESCE(sum(filled), 0) FROM project_daily_stats WHERE project_id = $1 AND day < $2::date - $3::int)`,
		projectID, lastDay.Format(time.DateOnly), statsDays-1).Scan(&st.Current.Filled, &st.Earlier)
	if err != nil {
		return st, fmt.Errorf("count the running day: %w", err)
	}

	days, err := q.QueryContext(ctx, `
		SELECT g::date, COALESCE(s.filled, 0)
		FROM generate_series(
			greatest((SELECT min(day) FROM project_daily_stats WHERE project_id = $1), $2::date - $3::int),
			$2::date, interval '1 day') g
		LEFT JOIN project_daily_stats s ON s.project_id = $1 AND s.day = g::date
		WHERE EXISTS (SELECT 1 FROM project_daily_stats WHERE project_id = $1)
		ORDER BY g`, projectID, lastDay.Format(time.DateOnly), statsDays-1)
	if err != nil {
		return st, fmt.Errorf("select daily statistics: %w", err)
	}
	defer func() { _ = days.Close() }()
	for days.Next() {
		var d domain.DayStat
		if err := days.Scan(&d.Day, &d.Filled); err != nil {
			return st, fmt.Errorf("scan day: %w", err)
		}
		st.Days = append(st.Days, d)
	}
	if err := days.Err(); err != nil {
		return st, fmt.Errorf("select daily statistics: %w", err)
	}

	users, err := q.QueryContext(ctx, `
		SELECT COALESCE(u.id::text, ''), COALESCE(u.display_name, ''), COALESCE(u.color, ''), COALESCE(a.sha256, ''), count(*)
		FROM participants p
		LEFT JOIN users u ON u.id = p.filled_by
		LEFT JOIN user_avatars a ON a.user_id = u.id
		WHERE p.project_id = $1 AND p.filled_at IS NOT NULL
		GROUP BY u.id, u.display_name, u.color, a.sha256
		ORDER BY count(*) DESC, u.display_name`, projectID)
	if err != nil {
		return st, fmt.Errorf("select user statistics: %w", err)
	}
	defer func() { _ = users.Close() }()
	for users.Next() {
		var u domain.UserStat
		if err := users.Scan(&u.ID, &u.DisplayName, &u.Color, &u.AvatarSHA, &u.Filled); err != nil {
			return st, fmt.Errorf("scan user statistics: %w", err)
		}
		st.Users = append(st.Users, u)
	}
	if err := users.Err(); err != nil {
		return st, fmt.Errorf("select user statistics: %w", err)
	}
	return st, nil
}
