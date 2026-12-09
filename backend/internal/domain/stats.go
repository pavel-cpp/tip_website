package domain

import "time"

// ProjectStats describes how far a project's tickets are filled. A ticket is filled when it has a name or a phone.
type ProjectStats struct {
	Total, Filled int
	// Days are the recorded daily results, oldest first, without gaps.
	Days []DayStat
	// Current is the day still running (not recorded yet), counted live.
	Current DayStat
	// Earlier sums the recorded days older than Days, so that Earlier, Days and Current add up to Filled
	// (as long as no row filled on a recorded day was cleared since).
	Earlier int
	// Users says who filled the currently filled tickets, most first.
	Users []UserStat
}

// DayStat is the number of tickets filled during one statistics day.
type DayStat struct {
	Day    time.Time
	Filled int
}

// UserStat is the number of tickets one user filled; ID is empty when the author is unknown (deleted user).
type UserStat struct {
	ID, DisplayName, Color, AvatarSHA string
	Filled                            int
}

// A statistics day ends at 17:00 Moscow time (a fixed UTC+3, so no time zone database is needed), and
// whatever is filled later counts for the next day.
var statsZone = time.FixedZone("MSK", 3*60*60)

const statsCutHour = 17

// StatsClosedDay returns the date of the latest statistics day that has ended by now.
func StatsClosedDay(now time.Time) time.Time {
	t := now.In(statsZone).Add((24 - statsCutHour) * time.Hour)
	return time.Date(t.Year(), t.Month(), t.Day()-1, 0, 0, 0, 0, time.UTC)
}

// NextStatsCut returns the first 17:00 Moscow time after now.
func NextStatsCut(now time.Time) time.Time {
	t := now.In(statsZone)
	cut := time.Date(t.Year(), t.Month(), t.Day(), statsCutHour, 0, 0, 0, statsZone)
	if !cut.After(now) {
		cut = cut.AddDate(0, 0, 1)
	}
	return cut
}
