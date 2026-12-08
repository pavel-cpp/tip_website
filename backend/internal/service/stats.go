package service

import (
	"context"
	"fmt"
	"time"

	"github.com/pavel-cpp/tip_website/backend/internal/domain"
)

// StatsRepo reads project statistics and records the daily results.
type StatsRepo interface {
	// Stats returns the project's current numbers and its recorded days up to lastDay.
	Stats(ctx context.Context, projectID string, lastDay time.Time) (domain.ProjectStats, error)
	// RecordDays stores the daily results of every day up to lastDay that has none yet.
	RecordDays(ctx context.Context, lastDay time.Time) error
}

// StatsService answers the project statistics.
type StatsService struct {
	repo     StatsRepo
	projects ProjectReader
	clock    Clock
}

// NewStatsService wires the service.
func NewStatsService(repo StatsRepo, projects ProjectReader, clock Clock) *StatsService {
	return &StatsService{repo: repo, projects: projects, clock: clock}
}

// Get returns the statistics of a project the actor may see.
func (s *StatsService) Get(ctx context.Context, a domain.Actor, id string) (domain.ProjectStats, error) {
	if err := a.Require(domain.PermProjectStats); err != nil {
		return domain.ProjectStats{}, err
	}
	p, err := s.projects.Get(ctx, id)
	if err != nil {
		return domain.ProjectStats{}, err
	}
	if err := hidden(a, p); err != nil {
		return domain.ProjectStats{}, err
	}
	st, err := s.repo.Stats(ctx, id, domain.StatsClosedDay(s.clock.Now()))
	if err != nil {
		return domain.ProjectStats{}, fmt.Errorf("project statistics: %w", err)
	}
	return st, nil
}

// Record stores the results of the days that have ended; it is safe to repeat.
func (s *StatsService) Record(ctx context.Context) error {
	if err := s.repo.RecordDays(ctx, domain.StatsClosedDay(s.clock.Now())); err != nil {
		return fmt.Errorf("record daily statistics: %w", err)
	}
	return nil
}
