-- Private normalized snapshots. A NULL report is a revision-bearing tombstone.
CREATE TABLE IF NOT EXISTS library_weread_annual_snapshots(
 owner_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 year INTEGER NOT NULL CHECK(year BETWEEN 2000 AND 9999),
 report_json TEXT CHECK(report_json IS NULL OR json_valid(report_json)),
 revision INTEGER NOT NULL CHECK(revision>=0),
 fetch_generation INTEGER NOT NULL DEFAULT 0 CHECK(fetch_generation>=0),
 PRIMARY KEY(owner_id,year)
);
