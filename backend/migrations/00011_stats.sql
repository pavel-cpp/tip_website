-- +goose Up
-- Who filled a ticket and when: set when a row stops being empty, cleared when it is emptied again.
ALTER TABLE participants
    ADD COLUMN filled_by uuid REFERENCES users ON DELETE SET NULL,
    ADD COLUMN filled_at timestamptz;

-- The history before this migration is the best guess available: the last write of every filled row.
UPDATE participants SET filled_by = updated_by, filled_at = updated_at WHERE name <> '' OR phone <> '';

-- A trigger, so that every way of writing rows (cell edit, paste, import, clear) is covered at once.
-- +goose StatementBegin
CREATE FUNCTION participants_track_filled() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.name = '' AND NEW.phone = '' THEN
        NEW.filled_at := NULL;
        NEW.filled_by := NULL;
    ELSIF TG_OP = 'INSERT' THEN
        NEW.filled_at := NEW.updated_at;
        NEW.filled_by := NEW.updated_by;
    ELSIF OLD.name = '' AND OLD.phone = '' THEN
        NEW.filled_at := NEW.updated_at;
        NEW.filled_by := NEW.updated_by;
    END IF;
    RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER participants_filled BEFORE INSERT OR UPDATE OF name, phone ON participants
    FOR EACH ROW EXECUTE FUNCTION participants_track_filled();

CREATE INDEX participants_filled_by_idx ON participants (filled_by);

-- Tickets filled per day, written once at 22:00 Moscow time; a written day never changes.
CREATE TABLE project_daily_stats (
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    day        date NOT NULL,
    filled     int  NOT NULL CHECK (filled >= 0),
    PRIMARY KEY (project_id, day)
);

-- Grant the new permission to an existing worker role. On a fresh database the role has no permissions yet and
-- gets its default set from the catalog, so nothing is inserted here.
INSERT INTO permissions (code, grp, description)
    VALUES ('project.stats', 'Projects', 'View project statistics') ON CONFLICT (code) DO NOTHING;
-- Tokens are re-issued (epoch) only when a role actually changed.
WITH granted AS (
    INSERT INTO role_permissions (role_id, permission)
        SELECT r.id, 'project.stats' FROM roles r
        JOIN role_permissions rp ON rp.role_id = r.id AND rp.permission = 'project.view'
        WHERE r.name IN ('admin', 'worker')
        ON CONFLICT DO NOTHING
        RETURNING 1
)
UPDATE authz_state SET epoch = epoch + 1 WHERE EXISTS (SELECT 1 FROM granted);

-- +goose Down
DELETE FROM permissions WHERE code = 'project.stats';
DROP TABLE project_daily_stats;
DROP INDEX participants_filled_by_idx;
DROP TRIGGER participants_filled ON participants;
DROP FUNCTION participants_track_filled();
ALTER TABLE participants DROP COLUMN filled_by, DROP COLUMN filled_at;
