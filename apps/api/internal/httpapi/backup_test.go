package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"
)

func TestWriteBackupsReturnsStoreErrors(t *testing.T) {
	_, _, st, dataDir := newTestServerWithStore(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := writeBackups(ctx, st, dataDir); err == nil {
		t.Fatal("canceled backup context should return an error")
	}
}

func TestWriteBackupsIncludeShopping(t *testing.T) {
	srv, session, st, dataDir := newTestServerWithStore(t)

	created := doJSON(t, srv, http.MethodPost, "/api/shopping/lists", `{"name":"Groceries","icon":"cart"}`, session)
	var list struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(created), &list); err != nil || list.ID == "" {
		t.Fatalf("create list: %s", created)
	}
	sec := doJSON(t, srv, http.MethodPost, "/api/shopping/lists/"+list.ID+"/sections", `{"name":"Dairy"}`, session)
	var section struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(sec), &section); err != nil || section.ID == "" {
		t.Fatalf("create section: %s", sec)
	}
	doJSON(t, srv, http.MethodPost, "/api/shopping/lists/"+list.ID+"/items", `{"name":"Milk","quantity":"2","sectionId":"`+section.ID+`"}`, session)

	if err := writeBackups(context.Background(), st, dataDir); err != nil {
		t.Fatalf("write backups: %v", err)
	}
	matches, err := filepath.Glob(filepath.Join(dataDir, "backups", "cal-*.json"))
	if err != nil || len(matches) != 1 {
		t.Fatalf("backup files: %v %v", matches, err)
	}
	raw, err := os.ReadFile(matches[0])
	if err != nil {
		t.Fatalf("read backup: %v", err)
	}
	var payload struct {
		ShoppingLists    []json.RawMessage `json:"shoppingLists"`
		ShoppingSections []json.RawMessage `json:"shoppingSections"`
		ShoppingItems    []json.RawMessage `json:"shoppingItems"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		t.Fatalf("parse backup: %v", err)
	}
	if len(payload.ShoppingLists) != 1 || len(payload.ShoppingSections) != 1 || len(payload.ShoppingItems) != 1 {
		t.Fatalf("backup shopping counts: lists=%d sections=%d items=%d", len(payload.ShoppingLists), len(payload.ShoppingSections), len(payload.ShoppingItems))
	}

	preview := doJSON(t, srv, http.MethodPost, "/api/restore?dry=1", string(raw), session)
	var counts struct {
		ShoppingLists    struct{ Total, Existing int } `json:"shoppingLists"`
		ShoppingSections struct{ Total, Existing int } `json:"shoppingSections"`
		ShoppingItems    struct{ Total, Existing int } `json:"shoppingItems"`
	}
	if err := json.Unmarshal([]byte(preview), &counts); err != nil {
		t.Fatalf("parse restore preview: %v: %s", err, preview)
	}
	if counts.ShoppingLists.Total != 1 || counts.ShoppingLists.Existing != 1 ||
		counts.ShoppingSections.Total != 1 || counts.ShoppingSections.Existing != 1 ||
		counts.ShoppingItems.Total != 1 || counts.ShoppingItems.Existing != 1 {
		t.Fatalf("backup is not restore-compatible for shopping: %s", preview)
	}
}
