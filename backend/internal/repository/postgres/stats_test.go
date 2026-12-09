package postgres

import (
	"context"
	"testing"
	"time"
)

func TestStatsFillTrackingAndDailyRecord(t *testing.T) {
	d := newMigratedDB(t)
	ctx := context.Background()
	var user, project string
	if err := d.QueryRow(`INSERT INTO users (login, password_hash, display_name, color)
		VALUES ('stats_user', 'x', 'Stats', '#112233') RETURNING id::text`).Scan(&user); err != nil {
		t.Fatal(err)
	}
	if err := d.QueryRow(`INSERT INTO projects (title) VALUES ('stats') RETURNING id::text`).Scan(&project); err != nil {
		t.Fatal(err)
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := d.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	// 16:59:59 and 17:00 Moscow time on March 10th: the second one belongs to the 11th.
	exec(`INSERT INTO participants (project_id, number, name, updated_by, updated_at) VALUES
		($1, 1, 'a', $2, '2026-03-10T13:59:59Z'), ($1, 2, 'b', $2, '2026-03-10T14:00:00Z'), ($1, 3, '', $2, now()), ($1, 4, 'c', $2, '2026-03-10T10:00:00Z')`,
		project, user)
	exec(`UPDATE participants SET name = '' WHERE project_id = $1 AND number = 4`, project)

	r := NewStatsRepo(d)
	last := time.Date(2026, 3, 12, 0, 0, 0, 0, time.UTC)
	for range 2 {
		if err := r.RecordDays(ctx, last); err != nil {
			t.Fatal(err)
		}
	}
	st, err := r.Stats(ctx, project, last)
	if err != nil {
		t.Fatal(err)
	}
	if st.Total != 4 || st.Filled != 2 {
		t.Errorf("total, filled = %d, %d, want 4, 2", st.Total, st.Filled)
	}
	var days []int
	for _, d := range st.Days {
		days = append(days, d.Filled)
	}
	if len(days) != 3 || days[0] != 1 || days[1] != 1 || days[2] != 0 {
		t.Errorf("days = %v, want [1 1 0]", days)
	}
	// Filled after the last recorded day: counted live as the running day.
	exec(`UPDATE participants SET name = 'd', updated_at = '2026-03-13T10:00:00Z' WHERE project_id = $1 AND number = 3`, project)
	if st, err = r.Stats(ctx, project, last); err != nil {
		t.Fatal(err)
	}
	if st.Current.Filled != 1 || st.Earlier != 0 || st.Filled != 3 {
		t.Errorf("current, earlier, filled = %d, %d, %d, want 1, 0, 3", st.Current.Filled, st.Earlier, st.Filled)
	}
	// A month later the same records are older than the window.
	if st, err = r.Stats(ctx, project, last.AddDate(0, 1, 0)); err != nil {
		t.Fatal(err)
	}
	if st.Earlier != 2 {
		t.Errorf("earlier = %d, want 2", st.Earlier)
	}
	if len(st.Users) != 1 || st.Users[0].ID != user || st.Users[0].Filled != 3 {
		t.Errorf("users = %+v", st.Users)
	}
}
