package store

// Export/restore support for legacy collections that sit outside entries,
// people, files and shopping. Mail passwords are deliberately excluded from
// exports; metadata is there so users can reconnect accounts elsewhere.

import (
	"context"
	"time"
)

// BoardExport is the durable board definition. Unlike Board it omits live
// aggregate counts (total/done/minutes), which are derived at read time.
type BoardExport struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Color       string    `json:"color"`
	Description string    `json:"description"`
	TargetDate  *string   `json:"targetDate,omitempty"`
	ShareToken  *string   `json:"shareToken,omitempty"`
	ShareEdit   bool      `json:"shareEdit"`
	CreatedAt   time.Time `json:"createdAt"`
}

func (s *Store) ExportBoards(ctx context.Context, userID string) ([]BoardExport, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id::text, name, color, description, target_date::text, share_token, share_edit, created_at
		FROM boards WHERE user_id = $1 ORDER BY created_at`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []BoardExport{}
	for rows.Next() {
		var b BoardExport
		if err := rows.Scan(&b.ID, &b.Name, &b.Color, &b.Description, &b.TargetDate, &b.ShareToken, &b.ShareEdit, &b.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

func (s *Store) AllBoardColumns(ctx context.Context, userID string) ([]BoardColumn, error) {
	rows, err := s.db.Query(ctx, `
		SELECT c.id::text, c.board_id::text, c.name, c.position, c.wip_limit
		FROM board_columns c JOIN boards b ON b.id = c.board_id
		WHERE b.user_id = $1 ORDER BY c.board_id, c.position`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []BoardColumn{}
	for rows.Next() {
		var col BoardColumn
		if err := rows.Scan(&col.ID, &col.BoardID, &col.Name, &col.Position, &col.WipLimit); err != nil {
			return nil, err
		}
		out = append(out, col)
	}
	return out, rows.Err()
}

// RestoreBoards/RestoreBoardColumns are additive like the other restore
// paths. Share tokens are preserved when still free; a copied token never
// blocks the board itself from restoring.
func (s *Store) RestoreBoards(ctx context.Context, userID string, boards []BoardExport) (int, error) {
	n := 0
	for _, b := range boards {
		if b.ID == "" || b.Name == "" {
			continue
		}
		if b.CreatedAt.IsZero() {
			b.CreatedAt = time.Now()
		}
		res, err := s.db.Exec(ctx, `
			INSERT INTO boards (id, user_id, name, color, description, target_date, share_token, share_edit, created_at)
			SELECT $1::uuid, $2, $3, coalesce(nullif($4, ''), 'slate'), $5, nullif($6, '')::date,
			       CASE WHEN $7::text IS NOT NULL AND EXISTS (SELECT 1 FROM boards WHERE share_token = $7) THEN NULL ELSE $7 END,
			       CASE WHEN $7::text IS NOT NULL AND NOT EXISTS (SELECT 1 FROM boards WHERE share_token = $7) THEN $8 ELSE false END, $9
			ON CONFLICT (id) DO NOTHING
		`, b.ID, userID, b.Name, b.Color, b.Description, b.TargetDate, b.ShareToken, b.ShareEdit, b.CreatedAt)
		if err != nil {
			return n, err
		}
		n += int(res.RowsAffected())
	}
	return n, nil
}

func (s *Store) RestoreBoardColumns(ctx context.Context, userID string, columns []BoardColumn) (int, error) {
	n := 0
	for _, col := range columns {
		if col.ID == "" || col.BoardID == "" || col.Name == "" {
			continue
		}
		res, err := s.db.Exec(ctx, `
			INSERT INTO board_columns (id, board_id, name, position, wip_limit)
			SELECT $1::uuid, $2::uuid, $3, $4, $5::integer
			WHERE EXISTS (SELECT 1 FROM boards WHERE id = $2::uuid AND user_id = $6)
			ON CONFLICT (id) DO NOTHING
		`, col.ID, col.BoardID, col.Name, col.Position, col.WipLimit, userID)
		if err != nil {
			return n, err
		}
		n += int(res.RowsAffected())
	}
	return n, nil
}

// AllTimeEntries returns the complete time log, including a running timer.
func (s *Store) AllTimeEntries(ctx context.Context, userID string) ([]TimeEntry, error) {
	rows, err := s.db.Query(ctx, `
		SELECT t.id::text, t.entry_id::text, coalesce(e.title, t.note), t.start_at, t.end_at, t.note, t.planned_minutes,
		       t.billable, t.hourly_rate, t.project_id::text, coalesce(b.name, ''), t.tags
		FROM time_entries t
		LEFT JOIN entries e ON e.id = t.entry_id
		LEFT JOIN boards b ON b.id = t.project_id
		WHERE t.user_id = $1
		ORDER BY t.start_at`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TimeEntry{}
	for rows.Next() {
		var t TimeEntry
		if err := rows.Scan(&t.ID, &t.EntryID, &t.Title, &t.StartAt, &t.EndAt, &t.Note, &t.Planned, &t.Billable, &t.Rate, &t.ProjectID, &t.Project, &t.Tags); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// RestoreTimeEntries re-inserts time logs additively. References are kept only
// when the referenced entry/board belongs to this user; otherwise the time row
// survives detached rather than failing the restore. At most one open timer is
// restored because the database enforces one running timer per user.
func (s *Store) RestoreTimeEntries(ctx context.Context, userID string, entries []TimeEntry) (int, error) {
	n := 0
	for _, t := range entries {
		if t.ID == "" || t.StartAt.IsZero() {
			continue
		}
		if t.Tags == nil {
			t.Tags = []string{}
		}
		res, err := s.db.Exec(ctx, `
			INSERT INTO time_entries (id, user_id, entry_id, start_at, end_at, note, planned_minutes, billable, hourly_rate, project_id, tags)
			SELECT $1::uuid, $2,
			       CASE WHEN $3::uuid IS NOT NULL AND EXISTS (SELECT 1 FROM entries WHERE id = $3::uuid AND user_id = $2) THEN $3::uuid END,
			       $4, $5, $6, $7::integer, $8, $9::numeric,
			       CASE WHEN $10::uuid IS NOT NULL AND EXISTS (SELECT 1 FROM boards WHERE id = $10::uuid AND user_id = $2) THEN $10::uuid END,
			       coalesce($11::text[], '{}'::text[])
			WHERE $5::timestamptz IS NOT NULL OR NOT EXISTS (SELECT 1 FROM time_entries WHERE user_id = $2 AND end_at IS NULL)
			ON CONFLICT (id) DO NOTHING
		`, t.ID, userID, t.EntryID, t.StartAt, t.EndAt, t.Note, t.Planned, t.Billable, t.Rate, t.ProjectID, t.Tags)
		if err != nil {
			return n, err
		}
		n += int(res.RowsAffected())
	}
	return n, nil
}

// ExistingBoardColumnIDs supports restore dry-run counts. Ownership is
// resolved through the parent board because columns have no user_id.
func (s *Store) ExistingBoardColumnIDs(ctx context.Context, userID string, ids []string) (map[string]bool, error) {
	rows, err := s.db.Query(ctx, `
		SELECT c.id::text FROM board_columns c
		JOIN boards b ON b.id = c.board_id
		WHERE b.user_id = $1 AND c.id::text = ANY($2::text[])`, userID, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}

// LegacyDataReport is the Settings-page migration inventory. Counts are rows
// or distinct tag names, never record contents.
type LegacyDataReport struct {
	Links              int  `json:"links"`
	Files              int  `json:"files"`
	Boards             int  `json:"boards"`
	BoardColumns       int  `json:"boardColumns"`
	TimeEntries        int  `json:"timeEntries"`
	RunningTimeEntries int  `json:"runningTimeEntries"`
	MailAccounts       int  `json:"mailAccounts"`
	ShoppingLists      int  `json:"shoppingLists"`
	ShoppingItems      int  `json:"shoppingItems"`
	Tags               int  `json:"tags"`
	GitHubConnected    bool `json:"githubConnected"`
	HasLegacyData      bool `json:"hasLegacyData"`
}

func (s *Store) LegacyDataReport(ctx context.Context, userID string) (LegacyDataReport, error) {
	var r LegacyDataReport
	err := s.db.QueryRow(ctx, `
		SELECT
		  (SELECT count(*) FROM entries WHERE user_id = $1 AND deleted_at IS NULL AND type = 'link'),
		  (SELECT count(*) FROM files WHERE user_id = $1),
		  (SELECT count(*) FROM boards WHERE user_id = $1),
		  (SELECT count(*) FROM board_columns c JOIN boards b ON b.id = c.board_id WHERE b.user_id = $1),
		  (SELECT count(*) FROM time_entries WHERE user_id = $1),
		  (SELECT count(*) FROM time_entries WHERE user_id = $1 AND end_at IS NULL),
		  (SELECT count(*) FROM mail_accounts WHERE user_id = $1),
		  (SELECT count(*) FROM shopping_lists WHERE user_id = $1),
		  (SELECT count(*) FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id WHERE l.user_id = $1),
		  (SELECT count(DISTINCT tag) FROM (
		    SELECT unnest(tags) AS tag FROM entries WHERE user_id = $1 AND deleted_at IS NULL
		    UNION ALL SELECT unnest(tags) FROM files WHERE user_id = $1
		    UNION ALL SELECT unnest(tags) FROM time_entries WHERE user_id = $1
		    UNION ALL SELECT unnest(tags) FROM people WHERE user_id = $1
		  ) all_tags),
		  EXISTS (SELECT 1 FROM settings WHERE user_id = $1 AND coalesce(github_token, '') <> '')`,
		userID).
		Scan(&r.Links, &r.Files, &r.Boards, &r.BoardColumns, &r.TimeEntries, &r.RunningTimeEntries,
			&r.MailAccounts, &r.ShoppingLists, &r.ShoppingItems, &r.Tags, &r.GitHubConnected)
	r.HasLegacyData = r.Links > 0 || r.Files > 0 || r.TimeEntries > 0 || r.MailAccounts > 0 ||
		r.ShoppingLists > 0 || r.Tags > 0 || r.GitHubConnected
	return r, err
}
