package db

import (
	"context"
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

// position 列の無かったころの viewer.db を開くと、列が足され、それまでの見え方
// (更新の新しい順) がそのまま並びになる。
func TestOpenAddsCollectionPosition(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "viewer.db")

	old, err := sql.Open("sqlite", dsn(path, ""))
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{
		`CREATE TABLE collections (
		  id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
		  title_en TEXT, description TEXT, cover_url TEXT,
		  sort TEXT NOT NULL DEFAULT 'manual', published INTEGER NOT NULL DEFAULT 0,
		  created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
		`INSERT INTO collections (id, slug, title, created_at, updated_at) VALUES
		  (1, 'a', 'A', 'x', '2026-01-01T00:00:00Z'),
		  (2, 'b', 'B', 'x', '2026-03-01T00:00:00Z'),
		  (3, 'c', 'C', 'x', '2026-02-01T00:00:00Z')`,
	} {
		if _, err := old.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	old.Close()

	for range 2 { // 2 回目の Open では何もしない
		d, err := Open(ctx, path)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		rows, err := d.R.Query(`SELECT slug || position FROM collections ORDER BY position`)
		if err != nil {
			t.Fatal(err)
		}
		for rows.Next() {
			var s string
			rows.Scan(&s)
			got = append(got, s)
		}
		rows.Close()
		if strings.Join(got, ",") != "b0,c1,a2" {
			t.Errorf("並び = %v, want b0,c1,a2", got)
		}
		d.Close()
	}
}
