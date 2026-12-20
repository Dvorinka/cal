package httpapi

// Shared account-export collection used by both the manual export endpoint and
// nightly backups. Keeping the reads in one place prevents the backup format
// from silently drifting behind /api/export.

import (
	"context"
	"fmt"

	"cal/apps/api/internal/store"
)

type exportData struct {
	Settings         store.Settings
	Entries          []store.Entry
	People           []store.Person
	PersonLinks      []store.PersonRelation
	PersonTimeline   []store.TimelineItem
	Files            []store.File
	ShoppingLists    []store.ShoppingList
	ShoppingSections []store.ShoppingSection
	ShoppingItems    []store.ShoppingItem
	Boards           []store.BoardExport
	BoardColumns     []store.BoardColumn
	TimeEntries      []store.TimeEntry
	MailAccounts     []store.MailAccount
}

func collectExportData(ctx context.Context, s *store.Store, userID string) (exportData, error) {
	var d exportData
	steps := []struct {
		name string
		load func() error
	}{
		{"settings", func() error { var err error; d.Settings, err = s.Settings(ctx, userID); return err }},
		{"entries", func() error { var err error; d.Entries, err = s.ListEntries(ctx, userID, "", "", ""); return err }},
		{"people", func() error { var err error; d.People, err = s.ListPeople(ctx, userID); return err }},
		{"person relations", func() error { var err error; d.PersonLinks, err = s.AllPersonRelations(ctx, userID); return err }},
		{"person timeline", func() error { var err error; d.PersonTimeline, err = s.AllTimeline(ctx, userID); return err }},
		{"files", func() error { var err error; d.Files, err = s.ListFiles(ctx, userID); return err }},
		{"shopping lists", func() error { var err error; d.ShoppingLists, err = s.ListShoppingLists(ctx, userID); return err }},
		{"shopping sections", func() error { var err error; d.ShoppingSections, err = s.AllShoppingSections(ctx, userID); return err }},
		{"shopping items", func() error { var err error; d.ShoppingItems, err = s.AllShoppingItems(ctx, userID); return err }},
		{"boards", func() error { var err error; d.Boards, err = s.ExportBoards(ctx, userID); return err }},
		{"board columns", func() error { var err error; d.BoardColumns, err = s.AllBoardColumns(ctx, userID); return err }},
		{"time entries", func() error { var err error; d.TimeEntries, err = s.AllTimeEntries(ctx, userID); return err }},
		{"mail accounts", func() error { var err error; d.MailAccounts, err = s.ListMailAccounts(ctx, userID); return err }},
	}
	for _, step := range steps {
		if err := step.load(); err != nil {
			return d, fmt.Errorf("%s: %w", step.name, err)
		}
	}
	return d, nil
}
