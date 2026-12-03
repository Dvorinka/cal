package store

// Backup is everything a user owns that export, nightly snapshots and restore
// carry. Restore is additive: a row whose id already exists is left alone, and
// a reference to a row the user does not own is dropped.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

type Backup struct {
	ExportedAt  time.Time     `json:"exportedAt"`
	User        *User         `json:"user,omitempty"`
	Settings    *Settings     `json:"settings,omitempty"`
	Workspaces  []Workspace   `json:"workspaces"`
	Boards      []BackupBoard `json:"boards"`
	Columns     []BoardColumn `json:"columns"`
	Entries     []Entry       `json:"entries"`
	TimeEntries []BackupTime  `json:"timeEntries"`
	Files       []File        `json:"files"`
}

type BackupBoard struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Color       string    `json:"color"`
	Description string    `json:"description"`
	TargetDate  *string   `json:"targetDate,omitempty"`
	WorkspaceID *string   `json:"workspaceId,omitempty"`
	CreatedAt   time.Time `json:"createdAt"`
}

type BackupTime struct {
	ID          string     `json:"id"`
	EntryID     *string    `json:"entryId,omitempty"`
	StartAt     time.Time  `json:"startAt"`
	EndAt       *time.Time `json:"endAt,omitempty"`
	Note        string     `json:"note"`
	Planned     *int       `json:"planned,omitempty"`
	Billable    bool       `json:"billable"`
	Rate        *float64   `json:"rate,omitempty"`
	ProjectID   *string    `json:"projectId,omitempty"`
	WorkspaceID *string    `json:"workspaceId,omitempty"`
	Tags        []string   `json:"tags"`
}

// Count summarises one collection of a restore preview.
type Count struct {
	Total    int `json:"total"`
	New      int `json:"new"`
	Existing int `json:"existing"`
}

func collect[T any](ctx context.Context, s *Store, query, userID string, scan func(pgx.Rows, *T) error) ([]T, error) {
	rows, err := s.db.Query(ctx, query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []T{}
	for rows.Next() {
		var v T
		if err := scan(rows, &v); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// Backup reads the user's data. Trashed entries and revisions are not included.
func (s *Store) Backup(ctx context.Context, userID string) (Backup, error) {
	b := Backup{ExportedAt: time.Now().UTC()}
	settings, err := s.Settings(ctx, userID)
	if err != nil {
		return b, err
	}
	b.Settings = &settings
	if b.Workspaces, err = s.ListWorkspaces(ctx, userID); err != nil {
		return b, err
	}
	if b.Boards, err = collect(ctx, s, `
		SELECT id::text, name, color, description, target_date::text, workspace_id::text, created_at
		FROM boards WHERE user_id = $1 ORDER BY created_at`, userID,
		func(r pgx.Rows, v *BackupBoard) error {
			return r.Scan(&v.ID, &v.Name, &v.Color, &v.Description, &v.TargetDate, &v.WorkspaceID, &v.CreatedAt)
		}); err != nil {
		return b, err
	}
	if b.Columns, err = collect(ctx, s, `
		SELECT c.id::text, c.board_id::text, c.name, c.position, c.wip_limit
		FROM board_columns c JOIN boards b ON b.id = c.board_id
		WHERE b.user_id = $1 ORDER BY c.board_id, c.position`, userID,
		func(r pgx.Rows, v *BoardColumn) error {
			return r.Scan(&v.ID, &v.BoardID, &v.Name, &v.Position, &v.WipLimit)
		}); err != nil {
		return b, err
	}
	if b.Entries, err = s.ListEntries(ctx, userID, "", "", ""); err != nil {
		return b, err
	}
	if b.TimeEntries, err = collect(ctx, s, `
		SELECT id::text, entry_id::text, start_at, end_at, note, planned_minutes, coalesce(billable, false),
		       hourly_rate, project_id::text, workspace_id::text, tags
		FROM time_entries WHERE user_id = $1 ORDER BY start_at`, userID,
		func(r pgx.Rows, v *BackupTime) error {
			return r.Scan(&v.ID, &v.EntryID, &v.StartAt, &v.EndAt, &v.Note, &v.Planned, &v.Billable,
				&v.Rate, &v.ProjectID, &v.WorkspaceID, &v.Tags)
		}); err != nil {
		return b, err
	}
	b.Files, err = s.ListFiles(ctx, userID)
	return b, err
}

func validEntryType(t string) bool { return t == "task" || t == "note" || t == "event" }

// Restore merges a backup in one transaction and returns the rows inserted per
// collection. Callers pass only the files whose binaries they wrote.
func (s *Store) Restore(ctx context.Context, userID string, b Backup) (map[string]int, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	n := map[string]int{"workspaces": 0, "boards": 0, "columns": 0, "entries": 0, "timeEntries": 0, "files": 0}
	insert := func(key, query string, args ...any) error {
		tag, err := tx.Exec(ctx, query, args...)
		if err == nil {
			n[key] += int(tag.RowsAffected())
		}
		return err
	}

	// Parents first: each later row only links to rows that exist by then.
	for _, w := range b.Workspaces {
		if err := insert("workspaces", `
			INSERT INTO workspaces (id, user_id, name, color, icon, position, created_at)
			VALUES ($1::uuid, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING`,
			w.ID, userID, w.Name, w.Color, w.Icon, w.Position, w.CreatedAt); err != nil {
			return nil, err
		}
	}
	for _, v := range b.Boards {
		if err := insert("boards", `
			INSERT INTO boards (id, user_id, name, color, description, target_date, workspace_id, created_at)
			VALUES ($1::uuid, $2, $3, $4, $5, $6::date,
				(SELECT id FROM workspaces WHERE id = $7::uuid AND user_id = $2), $8)
			ON CONFLICT (id) DO NOTHING`,
			v.ID, userID, v.Name, v.Color, v.Description, v.TargetDate, v.WorkspaceID, v.CreatedAt); err != nil {
			return nil, err
		}
	}
	for _, c := range b.Columns {
		if err := insert("columns", `
			INSERT INTO board_columns (id, board_id, name, position, wip_limit)
			SELECT $1::uuid, id, $3, $4, $5 FROM boards WHERE id = $2::uuid AND user_id = $6
			ON CONFLICT (id) DO NOTHING`,
			c.ID, c.BoardID, c.Name, c.Position, c.WipLimit, userID); err != nil {
			return nil, err
		}
	}
	added := []Entry{}
	for _, e := range b.Entries {
		if e.Title == "" || e.Date == "" || !validEntryType(e.Type) {
			continue
		}
		tag, err := tx.Exec(ctx, `
			INSERT INTO entries (id, user_id, title, content, type, link_url, date, start_time, end_time,
				completed, color, tags, recur, remind, pinned, position, workspace_id, board_id, column_id)
			VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, nullif($8, '')::time, nullif($9, '')::time,
				$10, $11, coalesce($12::text[], '{}'::text[]), coalesce(nullif($13, ''), 'none'), $14, $15, $16,
				(SELECT id FROM workspaces WHERE id = $17::uuid AND user_id = $2),
				(SELECT id FROM boards WHERE id = $18::uuid AND user_id = $2),
				(SELECT c.id FROM board_columns c JOIN boards bo ON bo.id = c.board_id
					WHERE c.id = $19::uuid AND bo.id = $18::uuid AND bo.user_id = $2))
			ON CONFLICT (id) DO NOTHING`,
			e.ID, userID, e.Title, e.Content, e.Type, e.LinkURL, e.Date, strOrEmpty(e.StartTime), strOrEmpty(e.EndTime),
			e.Completed, e.Color, e.Tags, e.Recur, e.Remind, e.Pinned, e.Position, e.WorkspaceID, e.BoardID, e.ColumnID)
		if err != nil {
			return nil, err
		}
		if tag.RowsAffected() == 1 {
			n["entries"]++
			added = append(added, e)
		}
	}
	// Dependencies need both ends present.
	for _, e := range added {
		if e.BlockedBy == nil {
			continue
		}
		if _, err := tx.Exec(ctx, `
			UPDATE entries SET blocked_by = (SELECT id FROM entries WHERE id = $2::uuid AND user_id = $3)
			WHERE id = $1::uuid AND user_id = $3`, e.ID, e.BlockedBy, userID); err != nil {
			return nil, err
		}
	}
	// A bare ON CONFLICT also skips a second running timer.
	for _, t := range b.TimeEntries {
		if err := insert("timeEntries", `
			INSERT INTO time_entries (id, user_id, entry_id, start_at, end_at, note, planned_minutes, billable,
				hourly_rate, project_id, workspace_id, tags)
			VALUES ($1::uuid, $2, (SELECT id FROM entries WHERE id = $3::uuid AND user_id = $2), $4, $5, $6, $7, $8, $9,
				(SELECT id FROM boards WHERE id = $10::uuid AND user_id = $2),
				(SELECT id FROM workspaces WHERE id = $11::uuid AND user_id = $2),
				coalesce($12::text[], '{}'::text[]))
			ON CONFLICT DO NOTHING`,
			t.ID, userID, t.EntryID, t.StartAt, t.EndAt, t.Note, t.Planned, t.Billable, t.Rate,
			t.ProjectID, t.WorkspaceID, t.Tags); err != nil {
			return nil, err
		}
	}
	for _, f := range b.Files {
		if err := insert("files", `
			INSERT INTO files (id, user_id, name, orig_name, size, mime, sha256, tags, workspace_id, created_at)
			VALUES ($1::uuid, $2, $3, $4, $5, $6, nullif($7, ''), coalesce($8::text[], '{}'::text[]),
				(SELECT id FROM workspaces WHERE id = $9::uuid AND user_id = $2), $10)
			ON CONFLICT DO NOTHING`,
			f.ID, userID, f.Name, f.OrigName, f.Size, f.Mime, f.Sha256, f.Tags, f.WorkspaceID, f.CreatedAt); err != nil {
			return nil, err
		}
	}
	return n, tx.Commit(ctx)
}

// existing counts the ids the user already has. The query comes from
// RestorePreview only, never from input.
func (s *Store) existing(ctx context.Context, query, userID string, ids []string) (Count, error) {
	c := Count{Total: len(ids)}
	if err := s.db.QueryRow(ctx, query, userID, ids).Scan(&c.Existing); err != nil {
		return c, err
	}
	c.New = c.Total - c.Existing
	return c, nil
}

// RestorePreview reports what Restore would merge, without writing.
func (s *Store) RestorePreview(ctx context.Context, userID string, b Backup) (map[string]Count, error) {
	ids := map[string][]string{}
	for _, v := range b.Workspaces {
		ids["workspaces"] = append(ids["workspaces"], v.ID)
	}
	for _, v := range b.Boards {
		ids["boards"] = append(ids["boards"], v.ID)
	}
	for _, v := range b.Columns {
		ids["columns"] = append(ids["columns"], v.ID)
	}
	for _, v := range b.Entries {
		ids["entries"] = append(ids["entries"], v.ID)
	}
	for _, v := range b.TimeEntries {
		ids["timeEntries"] = append(ids["timeEntries"], v.ID)
	}
	for _, v := range b.Files {
		ids["files"] = append(ids["files"], v.ID)
	}
	queries := map[string]string{
		"workspaces":  `SELECT count(*) FROM workspaces WHERE user_id = $1 AND id::text = ANY($2::text[])`,
		"boards":      `SELECT count(*) FROM boards WHERE user_id = $1 AND id::text = ANY($2::text[])`,
		"columns":     `SELECT count(*) FROM board_columns c JOIN boards b ON b.id = c.board_id WHERE b.user_id = $1 AND c.id::text = ANY($2::text[])`,
		"entries":     `SELECT count(*) FROM entries WHERE user_id = $1 AND id::text = ANY($2::text[])`,
		"timeEntries": `SELECT count(*) FROM time_entries WHERE user_id = $1 AND id::text = ANY($2::text[])`,
		"files":       `SELECT count(*) FROM files WHERE user_id = $1 AND id::text = ANY($2::text[])`,
	}
	out := map[string]Count{}
	for key, query := range queries {
		c, err := s.existing(ctx, query, userID, ids[key])
		if err != nil {
			return nil, err
		}
		out[key] = c
	}
	return out, nil
}
