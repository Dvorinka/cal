package httpapi

// Nightly JSON backup of every user's data to DATA_DIR/backups/, keeping the
// last 14 days. Restore-compatible with /api/export, without duplicating upload binaries.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"time"

	"cal/apps/api/internal/store"
)

const backupKeep = 14

// BackupLoop writes one backup per user per day.
func BackupLoop(ctx context.Context, s *store.Store, dataDir string) {
	run := func() {
		if err := writeBackups(ctx, s, dataDir); err != nil {
			log.Printf("backup: %v", err)
		}
	}
	run()
	ticker := time.NewTicker(24 * time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			run()
		}
	}
}

func writeBackups(ctx context.Context, s *store.Store, dataDir string) error {
	dir := filepath.Join(dataDir, "backups")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	userIDs, err := s.AllUserIDs(ctx)
	if err != nil {
		return err
	}
	day := time.Now().Format("2006-01-02")
	var backupErrs []error
	for _, userID := range userIDs {
		data, err := collectExportData(ctx, s, userID)
		if err != nil {
			backupErrs = append(backupErrs, fmt.Errorf("backup user %s collect: %w", userID, err))
			continue
		}
		// File rows are listed for completeness; the binaries already live in
		// uploads/ and are not duplicated 14× into backups. A JSON-only restore
		// skips file rows (no binaries in the archive).
		payload, err := json.MarshalIndent(map[string]any{
			"userId": userID, "settings": data.Settings, "entries": data.Entries, "exportedAt": time.Now(),
			"people": data.People, "personLinks": data.PersonLinks, "personTimeline": data.PersonTimeline, "files": data.Files,
			"shoppingLists": data.ShoppingLists, "shoppingSections": data.ShoppingSections, "shoppingItems": data.ShoppingItems,
			"boards": data.Boards, "boardColumns": data.BoardColumns, "timeEntries": data.TimeEntries, "mailAccounts": data.MailAccounts,
		}, "", "  ")
		if err != nil {
			backupErrs = append(backupErrs, fmt.Errorf("backup user %s encode: %w", userID, err))
			continue
		}
		path := filepath.Join(dir, "cal-"+userID+"-"+day+".json")
		if err := os.WriteFile(path, payload, 0o600); err != nil {
			backupErrs = append(backupErrs, fmt.Errorf("backup user %s write: %w", userID, err))
		}
	}
	if err := pruneBackups(dir); err != nil {
		backupErrs = append(backupErrs, fmt.Errorf("prune backups: %w", err))
	}
	return errors.Join(backupErrs...)
}

func pruneBackups(dir string) error {
	files, err := filepath.Glob(filepath.Join(dir, "cal-*.json"))
	if err != nil || len(files) <= backupKeep {
		return err
	}
	sort.Strings(files) // names end in YYYY-MM-DD → lexical = chronological
	for _, f := range files[:len(files)-backupKeep] {
		if err := os.Remove(f); err != nil {
			return err
		}
	}
	return nil
}
