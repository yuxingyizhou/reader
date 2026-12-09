import json
import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "cloudflare" / "migrations"


class RssManagementMigration(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript("""
            PRAGMA foreign_keys = ON;
            CREATE TABLE user (id TEXT PRIMARY KEY);
            CREATE TABLE shelf_entries (id TEXT PRIMARY KEY, user_id TEXT);
            INSERT INTO user VALUES ('owner'), ('other');
        """)
        for name in ("0015_library.sql", "0018_rss_article_state.sql"):
            self.db.executescript((ROOT / name).read_text())
        for owner, source, kind in [
            ("owner", "one", "newsletter"),
            ("owner", "two", "newsletter"),
            ("owner", "manual", "article"),
            ("other", "elsewhere", "newsletter"),
        ]:
            self.db.execute(
                "INSERT INTO library_content_items(id,owner_id,kind,title,source_url,category,status,saved_at) "
                "VALUES(?,?,?,?,?,'News','following',1)",
                (source, owner, kind, source, "https://example.org/" + source),
            )
        self.db.execute(
            "INSERT INTO library_rss_article_state VALUES('one','original',?,3,4,1,5)",
            (json.dumps({"title": "Article", "content": {"format": "text", "value": "Body"}}),),
        )
        selection = {"entryIds": ["book"], "contentIds": ["manual", "one", "two"], "exhibitions": []}
        snapshot = {"books": [{"title": "Published title"}], "content": [
            {"title": "Manual"}, {"title": "Subscription 1"}, {"title": "Subscription 2"}
        ]}
        self.db.execute("INSERT INTO library_publications VALUES('owner','publication','slug',1,2,?,?,1)",
                        (json.dumps(snapshot), json.dumps(selection)))
        self.db.commit()
        migration = ROOT / "0022_rss_management.sql"
        self.assertTrue(migration.is_file(), "RSS management migration is required")
        self.db.executescript(migration.read_text())

    def test_existing_and_new_groups_survive_the_last_subscription(self):
        self.assertEqual(self.db.execute("SELECT owner_id,name FROM library_rss_groups ORDER BY owner_id").fetchall(),
                         [("other", "News"), ("owner", "News")])
        self.db.execute("DELETE FROM library_content_items WHERE owner_id='owner' AND kind='newsletter'")
        self.assertEqual(self.db.execute("SELECT count(*) FROM library_rss_groups WHERE owner_id='owner'").fetchone(), (1,))
        self.db.execute("UPDATE library_content_items SET category='New' WHERE id='elsewhere'")
        self.assertEqual(self.db.execute("SELECT name FROM library_rss_groups WHERE owner_id='other' ORDER BY name").fetchall(),
                         [("New",), ("News",)])

    def test_subscription_delete_withdraws_only_its_existing_public_projection(self):
        self.db.execute("DELETE FROM library_content_items WHERE id='one'")
        slug, revision, saved, chosen = self.db.execute(
            "SELECT slug,revision,snapshot_json,selection_json FROM library_publications"
        ).fetchone()
        self.assertEqual((slug, revision), ("slug", 3))
        self.assertEqual(json.loads(chosen)["contentIds"], ["manual", "two"])
        self.assertEqual(json.loads(saved), {"books": [{"title": "Published title"}], "content": [
            {"title": "Manual"}, {"title": "Subscription 2"}
        ]})

    def test_archived_article_can_outlive_cascaded_history(self):
        self.db.execute("""
            INSERT INTO library_rss_archives(owner_id,subscription_id,article_id,source_title,source_url,article_json,saved_at)
            SELECT c.owner_id,c.id,s.article_id,c.title,c.source_url,s.article_json,s.updated_at
            FROM library_rss_article_state s JOIN library_content_items c ON c.id=s.subscription_id WHERE s.starred=1
        """)
        self.db.execute("DELETE FROM library_content_items WHERE id='one'")
        self.assertEqual(self.db.execute("SELECT count(*) FROM library_rss_article_state").fetchone(), (0,))
        row = self.db.execute("SELECT owner_id,source_title,source_url,article_json,saved_at FROM library_rss_archives").fetchone()
        self.assertEqual(row[:3], ("owner", "one", "https://example.org/one"))
        self.assertEqual(json.loads(row[3])["content"]["value"], "Body")
        self.assertEqual(row[4], 5)

    def test_legacy_manual_delete_still_revokes_its_publication(self):
        self.db.execute("DELETE FROM library_content_items WHERE id='manual'")
        self.assertEqual(self.db.execute("SELECT count(*) FROM library_publications").fetchone(), (0,))


if __name__ == "__main__":
    unittest.main()
