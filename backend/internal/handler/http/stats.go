package http

import (
	"context"
	"net/http"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/pavel-cpp/tip_website/backend/internal/domain"
	"github.com/pavel-cpp/tip_website/backend/internal/handler/http/gen"
)

// StatsService is the part of service.StatsService used by the handlers.
type StatsService interface {
	Get(ctx context.Context, a domain.Actor, projectID string) (domain.ProjectStats, error)
}

// StatsHandler implements the statistics operation of gen.ServerInterface.
type StatsHandler struct{ svc StatsService }

// NewStatsHandler returns the statistics endpoint.
func NewStatsHandler(svc StatsService) *StatsHandler { return &StatsHandler{svc: svc} }

// GetProjectStats implements gen.ServerInterface.
func (h *StatsHandler) GetProjectStats(w http.ResponseWriter, r *http.Request, id gen.ProjectId) {
	a, ok := actorOrFail(w, r)
	if !ok {
		return
	}
	st, err := h.svc.Get(r.Context(), a, id.String())
	if err != nil {
		fail(w, r, err)
		return
	}
	out := gen.ProjectStats{
		Total: st.Total, Filled: st.Filled, Earlier: st.Earlier,
		Current: gen.DayStat{Day: openapi_types.Date{Time: st.Current.Day}, Filled: st.Current.Filled},
		Days:    make([]gen.DayStat, len(st.Days)),
		Users:   make([]gen.UserStat, len(st.Users)),
	}
	for i, d := range st.Days {
		out.Days[i] = gen.DayStat{Day: openapi_types.Date{Time: d.Day}, Filled: d.Filled}
	}
	for i, u := range st.Users {
		out.Users[i] = gen.UserStat{Filled: u.Filled}
		uid, err := uuid.Parse(u.ID)
		if err != nil {
			continue // unknown author: only the number
		}
		ref := projectsContributors([]domain.Contributor{{ID: uid.String(), DisplayName: u.DisplayName, Color: u.Color, AvatarSHA: u.AvatarSHA}})[0]
		out.Users[i].User = &ref
	}
	writeJSON(w, http.StatusOK, out)
}
