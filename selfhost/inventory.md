# D1 迁移清单

基线 cloudflare-rebuild 0c5be8f，0001 至 0027。共 74 张业务表。下表来自空库结构，不代表已导入生产数据。

| 表 | 主键 | 外键数 | 源触发器数 |
|---|---|---:|---:|
| account | id | 1 | 0 |
| account_change_locks | user_id | 0 | 0 |
| admin_audit | id | 0 | 0 |
| ambers | user_id, book_id | 0 | 0 |
| anonymous_identities | user_id, book_id | 1 | 0 |
| book_cover_cleanup | object_key | 0 | 0 |
| book_cover_maintenance | id | 0 | 0 |
| book_covers | entry_id | 1 | 2 |
| book_totals | user_id, book_id | 0 | 0 |
| books | id | 0 | 0 |
| bootstrap_state | id | 0 | 0 |
| daily_totals | user_id, day | 0 | 0 |
| discussion_posts | id | 1 | 0 |
| discussion_receipts | user_id, request_id | 0 | 0 |
| library_book_organizer | owner_id | 1 | 0 |
| library_content_items | id | 0 | 4 |
| library_entry_details | entry_id | 1 | 4 |
| library_jev_settings | owner_id | 1 | 0 |
| library_jev_usage | owner_id, day | 1 | 0 |
| library_organizer_audit_fields | audit_id, field | 1 | 0 |
| library_organizer_audits | id | 2 | 0 |
| library_organizer_automation | owner_id | 1 | 0 |
| library_organizer_catalog_editions | edition_id | 0 | 0 |
| library_organizer_catalog_isbns | isbn, edition_id | 1 | 0 |
| library_organizer_field_locks | owner_id, entry_id, field | 2 | 0 |
| library_organizer_jobs | owner_id, entry_id | 2 | 0 |
| library_organizer_revoked_sources | owner_id, url | 1 | 0 |
| library_profile_avatars | owner_id | 1 | 0 |
| library_profiles | owner_id | 0 | 0 |
| library_publications | owner_id | 0 | 1 |
| library_receipts | owner_id, request_id | 0 | 0 |
| library_rss_archives | owner_id, subscription_id, article_id | 1 | 0 |
| library_rss_article_state | subscription_id, article_id | 1 | 0 |
| library_rss_feishu | owner_id | 1 | 0 |
| library_rss_feishu_runs | owner_id, local_day | 1 | 0 |
| library_rss_groups | owner_id, name | 1 | 0 |
| library_rss_settings | owner_id | 1 | 0 |
| library_weread_annual_snapshots | owner_id, year | 1 | 0 |
| library_write_auth | 无 | 0 | 1 |
| music_challenges | id | 2 | 0 |
| music_connections | user_id | 1 | 0 |
| music_generations | user_id | 1 | 0 |
| mutation_guards | scope | 0 | 1 |
| mutation_versions | scope | 0 | 0 |
| open_library_cache | cache_key | 0 | 0 |
| private_books | book_id | 1 | 0 |
| private_series | id | 2 | 0 |
| profiles | id | 0 | 0 |
| rate_limits | id | 0 | 0 |
| reader_annotations | user_id, book_id, hash, id | 2 | 0 |
| reader_bookmarks | user_id, book_id, hash, id | 2 | 0 |
| reader_file_cleanup | object_key | 0 | 0 |
| reader_progress | user_id, book_id, hash | 2 | 0 |
| reader_sync_receipts | user_id, book_id, hash, op_id | 2 | 0 |
| reader_uploads | id | 2 | 0 |
| reading_command_receipts | visit_id, epoch, seq | 0 | 0 |
| reading_notes | visit_id | 1 | 0 |
| reading_segments | id | 0 | 0 |
| reading_visits | id | 1 | 0 |
| room_permissions | room_id, user_id | 0 | 0 |
| rooms | id | 0 | 0 |
| schema_version | version | 0 | 0 |
| series_chapters | id | 1 | 0 |
| series_connections | owner_id, origin | 1 | 0 |
| series_media | chapter_id, kind | 1 | 0 |
| series_progress | chapter_id, kind | 1 | 0 |
| series_scan_previews | owner_id | 1 | 0 |
| session | id | 1 | 0 |
| shelf_entries | id | 1 | 7 |
| shelf_import_receipts | user_id, request_id | 0 | 0 |
| shelf_sources | user_id, provider, external_id | 1 | 0 |
| user | id | 0 | 1 |
| verification | id | 0 | 0 |
| weread_book_progress | user_id, external_id | 2 | 0 |

## 需逐一复核的 SQLite 触发器

- book_covers / book_cover_deleted
- book_covers / book_cover_key_changed
- library_content_items / library_content_delete
- library_content_items / library_rss_group_on_add
- library_content_items / library_rss_group_on_move
- library_content_items / library_rss_withdraw_public_content
- library_entry_details / library_details_owner_insert
- library_entry_details / library_details_owner_update
- library_entry_details / library_organizer_classification_edited
- library_entry_details / library_organizer_lock_cleared_details
- library_publications / library_organizer_public_fields_edited
- library_write_auth / library_write_auth_check
- mutation_guards / verify_mutation_version
- shelf_entries / book_cover_entry_added
- shelf_entries / book_cover_metadata_refreshed
- shelf_entries / book_cover_source_changed
- shelf_entries / library_organizer_enqueue_new
- shelf_entries / library_organizer_intro_edited
- shelf_entries / library_organizer_lock_cleared_intro
- shelf_entries / library_source_delete
- user / library_account_delete
