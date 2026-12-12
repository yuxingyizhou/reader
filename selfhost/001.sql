CREATE TABLE IF NOT EXISTS `user` (
  `id` VARCHAR(160) NOT NULL,
  `name` LONGTEXT NOT NULL,
  `email` VARCHAR(512) NOT NULL,
  `emailVerified` BIGINT NOT NULL,
  `image` LONGTEXT,
  `createdAt` DATETIME(3) NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  `isAnonymous` BIGINT,
  `role` LONGTEXT,
  `banned` BIGINT,
  `banReason` LONGTEXT,
  `banExpires` DATETIME(3),
  UNIQUE KEY (`email`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `session` (
  `id` VARCHAR(160) NOT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `token` VARCHAR(512) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  `ipAddress` LONGTEXT,
  `userAgent` LONGTEXT,
  `userId` VARCHAR(160) NOT NULL,
  `impersonatedBy` LONGTEXT,
  KEY (`userId`),
  UNIQUE KEY (`token`),
  PRIMARY KEY (`id`),
  FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `account` (
  `id` VARCHAR(160) NOT NULL,
  `accountId` LONGTEXT NOT NULL,
  `providerId` LONGTEXT NOT NULL,
  `userId` VARCHAR(160) NOT NULL,
  `accessToken` LONGTEXT,
  `refreshToken` LONGTEXT,
  `idToken` LONGTEXT,
  `accessTokenExpiresAt` DATETIME(3),
  `refreshTokenExpiresAt` DATETIME(3),
  `scope` LONGTEXT,
  `password` LONGTEXT,
  `createdAt` DATETIME(3) NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  KEY (`userId`),
  PRIMARY KEY (`id`),
  FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `verification` (
  `id` VARCHAR(160) NOT NULL,
  `identifier` VARCHAR(512) NOT NULL,
  `value` LONGTEXT NOT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  KEY (`identifier`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `schema_version` (
  `version` BIGINT NOT NULL,
  `applied_at` BIGINT NOT NULL,
  PRIMARY KEY (`version`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `mutation_versions` (
  `scope` VARCHAR(512) NOT NULL,
  `version` BIGINT NOT NULL DEFAULT (0),
  PRIMARY KEY (`scope`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `mutation_guards` (
  `scope` VARCHAR(512) NOT NULL,
  `expected` BIGINT NOT NULL,
  PRIMARY KEY (`scope`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `profiles` (
  `id` VARCHAR(160) NOT NULL,
  `nickname` LONGTEXT NOT NULL,
  `avatar` LONGTEXT NOT NULL DEFAULT ('fox'),
  `total_seconds` DOUBLE NOT NULL DEFAULT (0),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `rooms` (
  `id` VARCHAR(160) NOT NULL,
  `name` LONGTEXT NOT NULL,
  `capacity` BIGINT NOT NULL,
  `visibility` LONGTEXT NOT NULL,
  `owner_id` LONGTEXT,
  `invite_hash` LONGTEXT,
  `permission_version` BIGINT NOT NULL DEFAULT (0),
  `created_at` BIGINT NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `reading_visits` (
  `id` VARCHAR(160) NOT NULL,
  `user_id` VARCHAR(160) NOT NULL,
  `room_id` VARCHAR(160) NOT NULL,
  `book_id` LONGTEXT,
  `client_id` LONGTEXT NOT NULL,
  `epoch` LONGTEXT NOT NULL,
  `seq` BIGINT NOT NULL DEFAULT (0),
  `seat_no` BIGINT NOT NULL,
  `state` LONGTEXT NOT NULL,
  `started_at` BIGINT NOT NULL,
  `ended_at` BIGINT,
  `last_tick` BIGINT NOT NULL,
  `last_activity` BIGINT NOT NULL,
  `lease_until` BIGINT NOT NULL,
  `idle_prompt_at` BIGINT,
  `rest_started_at` BIGINT,
  `seconds` DOUBLE NOT NULL DEFAULT (0),
  KEY (`user_id`, `started_at`),
  UNIQUE KEY (`room_id`, `seat_no`, ((IF(ended_at IS NULL,1,NULL)))),
  UNIQUE KEY (`user_id`, ((IF(ended_at IS NULL,1,NULL)))),
  PRIMARY KEY (`id`),
  FOREIGN KEY (`room_id`) REFERENCES `rooms` (`id`) ON DELETE NO ACTION
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `reading_segments` (
  `id` VARCHAR(160) NOT NULL,
  `visit_id` LONGTEXT NOT NULL,
  `user_id` LONGTEXT NOT NULL,
  `book_id` LONGTEXT,
  `started_at` BIGINT NOT NULL,
  `ended_at` BIGINT NOT NULL,
  `seconds` DOUBLE NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `reading_command_receipts` (
  `visit_id` VARCHAR(160) NOT NULL,
  `epoch` VARCHAR(160) NOT NULL,
  `seq` BIGINT NOT NULL,
  `payload` LONGTEXT NOT NULL,
  `ack` LONGTEXT NOT NULL,
  `created_at` BIGINT NOT NULL,
  PRIMARY KEY (`visit_id`, `epoch`, `seq`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `daily_totals` (
  `user_id` VARCHAR(160) NOT NULL,
  `day` VARCHAR(160) NOT NULL,
  `seconds` DOUBLE NOT NULL DEFAULT (0),
  PRIMARY KEY (`user_id`, `day`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `book_totals` (
  `user_id` VARCHAR(160) NOT NULL,
  `book_id` VARCHAR(160) NOT NULL,
  `seconds` DOUBLE NOT NULL DEFAULT (0),
  PRIMARY KEY (`user_id`, `book_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `ambers` (
  `user_id` VARCHAR(160) NOT NULL,
  `book_id` VARCHAR(160) NOT NULL,
  `created_at` BIGINT NOT NULL,
  PRIMARY KEY (`user_id`, `book_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `account_change_locks` (
  `user_id` VARCHAR(160) NOT NULL,
  `nonce` LONGTEXT NOT NULL,
  `expires_at` BIGINT NOT NULL,
  PRIMARY KEY (`user_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `room_permissions` (
  `room_id` VARCHAR(160) NOT NULL,
  `user_id` VARCHAR(160) NOT NULL,
  `permission_version` BIGINT NOT NULL,
  PRIMARY KEY (`room_id`, `user_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `rate_limits` (
  `id` VARCHAR(160) NOT NULL,
  `count` BIGINT NOT NULL,
  `expires_at` BIGINT NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `bootstrap_state` (
  `id` BIGINT NOT NULL,
  `closed` BIGINT NOT NULL DEFAULT (0),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `admin_audit` (
  `id` VARCHAR(160) NOT NULL,
  `actor_id` LONGTEXT NOT NULL,
  `target_id` LONGTEXT,
  `action` LONGTEXT NOT NULL,
  `created_at` BIGINT NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `books` (
  `id` VARCHAR(160) NOT NULL,
  `title` LONGTEXT NOT NULL,
  `author` LONGTEXT NOT NULL,
  `identity_key` VARCHAR(512) NOT NULL,
  `created_at` BIGINT NOT NULL,
  UNIQUE KEY (`identity_key`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `reading_notes` (
  `visit_id` VARCHAR(160) NOT NULL,
  `user_id` LONGTEXT NOT NULL,
  `body` LONGTEXT NOT NULL,
  `updated_at` BIGINT NOT NULL,
  PRIMARY KEY (`visit_id`),
  FOREIGN KEY (`visit_id`) REFERENCES `reading_visits` (`id`) ON DELETE NO ACTION
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `anonymous_identities` (
  `user_id` VARCHAR(160) NOT NULL,
  `book_id` VARCHAR(160) NOT NULL,
  `anonymous_id` VARCHAR(160) NOT NULL,
  `alias` VARCHAR(160) NOT NULL,
  PRIMARY KEY (`user_id`, `book_id`),
  UNIQUE KEY (`alias`),
  UNIQUE KEY (`anonymous_id`),
  FOREIGN KEY (`book_id`) REFERENCES `books` (`id`) ON DELETE NO ACTION
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `discussion_posts` (
  `id` VARCHAR(160) NOT NULL,
  `user_id` VARCHAR(160) NOT NULL,
  `book_id` VARCHAR(160) NOT NULL,
  `slot` BIGINT NOT NULL,
  `kind` LONGTEXT NOT NULL,
  `body` LONGTEXT NOT NULL,
  `excerpt` LONGTEXT NOT NULL,
  `withdrawn` BIGINT NOT NULL DEFAULT (0),
  `deleted` BIGINT NOT NULL DEFAULT (0),
  `created_at` BIGINT NOT NULL,
  `updated_at` BIGINT NOT NULL,
  KEY (`book_id`, `created_at`, `id`),
  UNIQUE KEY (`user_id`, `book_id`, `slot`, ((IF(withdrawn=0 AND deleted=0,1,NULL)))),
  PRIMARY KEY (`id`),
  FOREIGN KEY (`book_id`) REFERENCES `books` (`id`) ON DELETE NO ACTION
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `discussion_receipts` (
  `user_id` VARCHAR(160) NOT NULL,
  `request_id` VARCHAR(160) NOT NULL,
  `payload_hash` LONGTEXT NOT NULL,
  `post_id` LONGTEXT NOT NULL,
  PRIMARY KEY (`user_id`, `request_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `shelf_entries` (
  `id` VARCHAR(160) NOT NULL,
  `user_id` VARCHAR(160) NOT NULL,
  `book_id` VARCHAR(160),
  `metadata` LONGTEXT NOT NULL,
  `identity_key` LONGTEXT NOT NULL,
  `status` VARCHAR(160) NOT NULL,
  `source` LONGTEXT NOT NULL,
  `hidden` BIGINT NOT NULL DEFAULT (0),
  `added_at` BIGINT NOT NULL,
  `external_read_at` BIGINT,
  `epub_intro` LONGTEXT,
  KEY (`user_id`, `hidden`, `status`, `added_at`),
  PRIMARY KEY (`id`),
  FOREIGN KEY (`book_id`) REFERENCES `books` (`id`) ON DELETE NO ACTION
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `shelf_sources` (
  `user_id` VARCHAR(160) NOT NULL,
  `provider` VARCHAR(160) NOT NULL,
  `external_id` VARCHAR(160) NOT NULL,
  `entry_id` VARCHAR(160) NOT NULL,
  `external_progress` DOUBLE,
  `source_private` BIGINT NOT NULL DEFAULT (0),
  KEY (`entry_id`),
  PRIMARY KEY (`user_id`, `provider`, `external_id`),
  FOREIGN KEY (`entry_id`) REFERENCES `shelf_entries` (`id`) ON DELETE NO ACTION
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `shelf_import_receipts` (
  `user_id` VARCHAR(160) NOT NULL,
  `request_id` VARCHAR(160) NOT NULL,
  `payload_hash` LONGTEXT NOT NULL,
  `response` LONGTEXT NOT NULL,
  `created_at` BIGINT NOT NULL,
  PRIMARY KEY (`user_id`, `request_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `weread_book_progress` (
  `user_id` VARCHAR(160) NOT NULL,
  `provider` VARCHAR(160) NOT NULL DEFAULT ('weread'),
  `external_id` VARCHAR(160) NOT NULL,
  `entry_id` VARCHAR(160) NOT NULL,
  `seconds` BIGINT NOT NULL,
  `progress` BIGINT NOT NULL,
  `status` LONGTEXT NOT NULL,
  `last_read_at` BIGINT,
  `amber_at` BIGINT,
  `synced_at` BIGINT NOT NULL,
  KEY (`user_id`, `entry_id`),
  PRIMARY KEY (`user_id`, `external_id`),
  FOREIGN KEY (`user_id`,`provider`,`external_id`) REFERENCES `shelf_sources` (`user_id`,`provider`,`external_id`) ON DELETE CASCADE,
  FOREIGN KEY (`entry_id`) REFERENCES `shelf_entries` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `music_connections` (
  `user_id` VARCHAR(160) NOT NULL,
  `sealed` LONGTEXT NOT NULL,
  `updated_at` BIGINT NOT NULL,
  PRIMARY KEY (`user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `music_generations` (
  `user_id` VARCHAR(160) NOT NULL,
  `current_id` LONGTEXT NOT NULL,
  PRIMARY KEY (`user_id`),
  FOREIGN KEY (`user_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `music_challenges` (
  `id` VARCHAR(160) NOT NULL,
  `user_id` VARCHAR(160) NOT NULL,
  `session_id` VARCHAR(160) NOT NULL,
  `sealed_key` LONGTEXT NOT NULL,
  `expires_at` BIGINT NOT NULL,
  `last_poll` BIGINT NOT NULL DEFAULT (0),
  UNIQUE KEY (`user_id`),
  PRIMARY KEY (`id`),
  FOREIGN KEY (`session_id`) REFERENCES `session` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`user_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `open_library_cache` (
  `cache_key` VARCHAR(512) NOT NULL,
  `data` LONGTEXT NOT NULL,
  `expires_at` BIGINT NOT NULL,
  KEY (`expires_at`),
  PRIMARY KEY (`cache_key`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `reader_uploads` (
  `id` VARCHAR(160) NOT NULL,
  `book_id` VARCHAR(160) NOT NULL,
  `owner_id` VARCHAR(160) NOT NULL,
  `object_key` VARCHAR(512) NOT NULL,
  `filename` LONGTEXT NOT NULL,
  `bytes` BIGINT NOT NULL,
  `sha256` LONGTEXT NOT NULL,
  `status` VARCHAR(160) NOT NULL,
  `created_at` BIGINT NOT NULL,
  `expires_at` BIGINT NOT NULL,
  KEY (`owner_id`),
  KEY (`book_id`, `status`, `created_at`),
  UNIQUE KEY (`object_key`),
  PRIMARY KEY (`id`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE NO ACTION,
  FOREIGN KEY (`book_id`) REFERENCES `books` (`id`) ON DELETE NO ACTION
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `reader_file_cleanup` (
  `object_key` VARCHAR(512) NOT NULL,
  `bytes` BIGINT NOT NULL,
  `created_at` BIGINT NOT NULL,
  `generation` BIGINT NOT NULL DEFAULT (0),
  `available_at` BIGINT NOT NULL DEFAULT (0),
  PRIMARY KEY (`object_key`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `reader_progress` (
  `user_id` VARCHAR(160) NOT NULL,
  `book_id` VARCHAR(160) NOT NULL,
  `hash` VARCHAR(160) NOT NULL,
  `value_json` LONGTEXT,
  `revision` BIGINT NOT NULL DEFAULT (0),
  `state_version` BIGINT NOT NULL DEFAULT (0),
  `updated_at` BIGINT NOT NULL DEFAULT (0),
  `device_id` LONGTEXT,
  KEY (`user_id`, `updated_at`, `book_id`, `hash`),
  PRIMARY KEY (`user_id`, `book_id`, `hash`),
  FOREIGN KEY (`book_id`) REFERENCES `books` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`user_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `reader_annotations` (
  `user_id` VARCHAR(160) NOT NULL,
  `book_id` VARCHAR(160) NOT NULL,
  `hash` VARCHAR(160) NOT NULL,
  `id` VARCHAR(160) NOT NULL,
  `value_json` LONGTEXT,
  `revision` BIGINT NOT NULL,
  `created_at` BIGINT NOT NULL,
  `updated_at` BIGINT NOT NULL,
  `deleted` BIGINT NOT NULL DEFAULT (0),
  KEY (`book_id`),
  PRIMARY KEY (`user_id`, `book_id`, `hash`, `id`),
  FOREIGN KEY (`book_id`) REFERENCES `books` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`user_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `reader_bookmarks` (
  `user_id` VARCHAR(160) NOT NULL,
  `book_id` VARCHAR(160) NOT NULL,
  `hash` VARCHAR(160) NOT NULL,
  `id` VARCHAR(160) NOT NULL,
  `value_json` LONGTEXT,
  `revision` BIGINT NOT NULL,
  `created_at` BIGINT NOT NULL,
  `updated_at` BIGINT NOT NULL,
  `deleted` BIGINT NOT NULL DEFAULT (0),
  KEY (`book_id`),
  PRIMARY KEY (`user_id`, `book_id`, `hash`, `id`),
  FOREIGN KEY (`book_id`) REFERENCES `books` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`user_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `reader_sync_receipts` (
  `user_id` VARCHAR(160) NOT NULL,
  `book_id` VARCHAR(160) NOT NULL,
  `hash` VARCHAR(160) NOT NULL,
  `op_id` VARCHAR(160) NOT NULL,
  `payload_hash` LONGTEXT NOT NULL,
  `result_json` LONGTEXT NOT NULL,
  `created_at` BIGINT NOT NULL,
  KEY (`book_id`),
  PRIMARY KEY (`user_id`, `book_id`, `hash`, `op_id`),
  FOREIGN KEY (`book_id`) REFERENCES `books` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`user_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `private_books` (
  `book_id` VARCHAR(160) NOT NULL,
  `user_id` VARCHAR(160) NOT NULL,
  KEY (`user_id`),
  PRIMARY KEY (`book_id`),
  FOREIGN KEY (`book_id`) REFERENCES `books` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `book_covers` (
  `entry_id` VARCHAR(160) NOT NULL,
  `source_json` LONGTEXT NOT NULL,
  `resolved_source` LONGTEXT,
  `state` VARCHAR(160) NOT NULL,
  `generation` BIGINT NOT NULL DEFAULT (1),
  `object_key` LONGTEXT,
  `mime` LONGTEXT,
  `bytes` BIGINT NOT NULL DEFAULT (0),
  `attempts` BIGINT NOT NULL DEFAULT (0),
  `retry_at` BIGINT NOT NULL DEFAULT (0),
  `updated_at` BIGINT NOT NULL DEFAULT (0),
  `saved_at` BIGINT,
  `last_error` LONGTEXT,
  `epub_embedded` BIGINT NOT NULL DEFAULT (0),
  KEY (`state`, `retry_at`, `attempts`),
  PRIMARY KEY (`entry_id`),
  FOREIGN KEY (`entry_id`) REFERENCES `shelf_entries` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `book_cover_cleanup` (
  `object_key` VARCHAR(512) NOT NULL,
  `generation` BIGINT NOT NULL DEFAULT (1),
  `created_at` BIGINT NOT NULL DEFAULT (UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000),
  PRIMARY KEY (`object_key`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `book_cover_maintenance` (
  `id` BIGINT NOT NULL,
  `cursor` LONGTEXT,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_entry_details` (
  `entry_id` VARCHAR(160) NOT NULL,
  `owner_id` VARCHAR(160) NOT NULL,
  `rating` BIGINT,
  `pages` BIGINT,
  `publication_year` BIGINT,
  `completed_date` LONGTEXT,
  `started_date` LONGTEXT,
  `category` LONGTEXT,
  `tags_json` LONGTEXT NOT NULL DEFAULT ('[]'),
  `revision` BIGINT NOT NULL DEFAULT (1),
  `updated_at` BIGINT NOT NULL,
  KEY (`owner_id`),
  PRIMARY KEY (`entry_id`),
  FOREIGN KEY (`entry_id`) REFERENCES `shelf_entries` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_profiles` (
  `owner_id` VARCHAR(160) NOT NULL,
  `display_title` LONGTEXT NOT NULL DEFAULT (''),
  `bio` LONGTEXT NOT NULL DEFAULT (''),
  `links_json` LONGTEXT NOT NULL DEFAULT ('[]'),
  `revision` BIGINT NOT NULL DEFAULT (1),
  PRIMARY KEY (`owner_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_content_items` (
  `id` VARCHAR(160) NOT NULL,
  `owner_id` VARCHAR(160) NOT NULL,
  `kind` VARCHAR(160) NOT NULL,
  `title` LONGTEXT NOT NULL,
  `author` LONGTEXT,
  `source_url` LONGTEXT,
  `description` LONGTEXT,
  `status` LONGTEXT NOT NULL,
  `category` LONGTEXT,
  `tags_json` LONGTEXT NOT NULL DEFAULT ('[]'),
  `saved_at` BIGINT NOT NULL,
  `read_at` BIGINT,
  `revision` BIGINT NOT NULL DEFAULT (1),
  KEY (`owner_id`, `kind`, `saved_at`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_receipts` (
  `owner_id` VARCHAR(160) NOT NULL,
  `request_id` VARCHAR(160) NOT NULL,
  `payload` LONGTEXT NOT NULL,
  `result` LONGTEXT NOT NULL,
  PRIMARY KEY (`owner_id`, `request_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_publications` (
  `owner_id` VARCHAR(160) NOT NULL,
  `id` VARCHAR(160) NOT NULL,
  `slug` VARCHAR(160) NOT NULL,
  `enabled` BIGINT NOT NULL DEFAULT (0),
  `revision` BIGINT NOT NULL,
  `snapshot_json` LONGTEXT NOT NULL,
  `selection_json` LONGTEXT NOT NULL,
  `published_at` BIGINT NOT NULL,
  UNIQUE KEY (`slug`),
  UNIQUE KEY (`id`),
  PRIMARY KEY (`owner_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_write_auth` (
  `owner_id` LONGTEXT NOT NULL,
  `session_id` LONGTEXT NOT NULL,
  `checked_at` BIGINT NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_jev_settings` (
  `owner_id` VARCHAR(160) NOT NULL,
  `credential` LONGTEXT,
  `enabled` BIGINT NOT NULL DEFAULT (0),
  `public_enabled` BIGINT NOT NULL DEFAULT (0),
  `model` LONGTEXT NOT NULL DEFAULT ('jev-latest'),
  `daily_limit` BIGINT NOT NULL DEFAULT (30),
  `revision` BIGINT NOT NULL DEFAULT (1),
  PRIMARY KEY (`owner_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_jev_usage` (
  `owner_id` VARCHAR(160) NOT NULL,
  `day` VARCHAR(160) NOT NULL,
  `used` BIGINT NOT NULL DEFAULT (0),
  PRIMARY KEY (`owner_id`, `day`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_weread_annual_snapshots` (
  `owner_id` VARCHAR(160) NOT NULL,
  `year` BIGINT NOT NULL,
  `report_json` LONGTEXT,
  `revision` BIGINT NOT NULL,
  `fetch_generation` BIGINT NOT NULL DEFAULT (0),
  PRIMARY KEY (`owner_id`, `year`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_rss_article_state` (
  `subscription_id` VARCHAR(160) NOT NULL,
  `article_id` VARCHAR(160) NOT NULL,
  `article_json` LONGTEXT NOT NULL,
  `read_at` BIGINT,
  `opened_at` BIGINT,
  `starred` BIGINT NOT NULL DEFAULT (0),
  `updated_at` BIGINT NOT NULL,
  KEY (`subscription_id`, `starred`, `updated_at`),
  KEY (`subscription_id`, `opened_at`),
  PRIMARY KEY (`subscription_id`, `article_id`),
  FOREIGN KEY (`subscription_id`) REFERENCES `library_content_items` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_rss_settings` (
  `owner_id` VARCHAR(160) NOT NULL,
  `refresh_days` BIGINT NOT NULL,
  `show_all` BIGINT NOT NULL DEFAULT (0),
  PRIMARY KEY (`owner_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_profile_avatars` (
  `owner_id` VARCHAR(160) NOT NULL,
  `avatar_data` LONGTEXT NOT NULL,
  PRIMARY KEY (`owner_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `library_profiles` (`owner_id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_rss_feishu` (
  `owner_id` VARCHAR(160) NOT NULL,
  `enabled` BIGINT NOT NULL DEFAULT (0),
  `time` LONGTEXT NOT NULL,
  `timezone` LONGTEXT NOT NULL,
  `credential` LONGTEXT,
  `next_run_at` BIGINT NOT NULL,
  `revision` BIGINT NOT NULL DEFAULT (1),
  `last_test_at` BIGINT NOT NULL DEFAULT (0),
  KEY (`enabled`, `next_run_at`),
  PRIMARY KEY (`owner_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_rss_feishu_runs` (
  `owner_id` VARCHAR(160) NOT NULL,
  `local_day` VARCHAR(160) NOT NULL,
  `scheduled_at` BIGINT NOT NULL,
  `status` LONGTEXT NOT NULL,
  `source_count` BIGINT NOT NULL DEFAULT (0),
  `failed_count` BIGINT NOT NULL DEFAULT (0),
  `article_count` BIGINT NOT NULL DEFAULT (0),
  `finished_at` BIGINT,
  KEY (`owner_id`, `scheduled_at`),
  PRIMARY KEY (`owner_id`, `local_day`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_rss_groups` (
  `owner_id` VARCHAR(160) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  PRIMARY KEY (`owner_id`, `name`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_rss_archives` (
  `owner_id` VARCHAR(160) NOT NULL,
  `subscription_id` VARCHAR(160) NOT NULL,
  `article_id` VARCHAR(160) NOT NULL,
  `source_title` LONGTEXT NOT NULL,
  `source_url` LONGTEXT,
  `article_json` LONGTEXT NOT NULL,
  `saved_at` BIGINT NOT NULL,
  KEY (`owner_id`, `saved_at`),
  PRIMARY KEY (`owner_id`, `subscription_id`, `article_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_book_organizer` (
  `owner_id` VARCHAR(160) NOT NULL,
  `provider` LONGTEXT NOT NULL,
  `base_url` LONGTEXT NOT NULL,
  `model` LONGTEXT NOT NULL,
  `credential` LONGTEXT,
  `terms_json` LONGTEXT NOT NULL,
  `revision` BIGINT NOT NULL,
  PRIMARY KEY (`owner_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_organizer_automation` (
  `owner_id` VARCHAR(160) NOT NULL,
  `auto_fill` BIGINT NOT NULL DEFAULT (0),
  `auto_publish` BIGINT NOT NULL DEFAULT (0),
  `pilot_verified_at` BIGINT,
  `pilot_summary` LONGTEXT,
  PRIMARY KEY (`owner_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_organizer_jobs` (
  `owner_id` VARCHAR(160) NOT NULL,
  `entry_id` VARCHAR(160) NOT NULL,
  `status` VARCHAR(160) NOT NULL,
  `reason` LONGTEXT,
  `attempts` BIGINT NOT NULL DEFAULT (0),
  `available_at` BIGINT NOT NULL,
  `lease` LONGTEXT,
  `cache_only` BIGINT NOT NULL DEFAULT (0),
  `automatic` BIGINT NOT NULL DEFAULT (0),
  `target` LONGTEXT NOT NULL DEFAULT ('all'),
  KEY (`status`, `available_at`),
  PRIMARY KEY (`owner_id`, `entry_id`),
  FOREIGN KEY (`entry_id`) REFERENCES `shelf_entries` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_organizer_audits` (
  `id` VARCHAR(160) NOT NULL,
  `owner_id` VARCHAR(160) NOT NULL,
  `entry_id` VARCHAR(160) NOT NULL,
  `evidence` LONGTEXT NOT NULL,
  `created_at` BIGINT NOT NULL,
  `undone_at` BIGINT,
  KEY (`owner_id`, `created_at`),
  PRIMARY KEY (`id`),
  FOREIGN KEY (`entry_id`) REFERENCES `shelf_entries` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_organizer_audit_fields` (
  `audit_id` VARCHAR(160) NOT NULL,
  `field` VARCHAR(160) NOT NULL,
  `before_value` LONGTEXT NOT NULL,
  `after_value` LONGTEXT NOT NULL,
  `active` BIGINT NOT NULL DEFAULT (1),
  `public_before` LONGTEXT,
  `publication_id` LONGTEXT,
  `public_active` BIGINT NOT NULL DEFAULT (0),
  PRIMARY KEY (`audit_id`, `field`),
  FOREIGN KEY (`audit_id`) REFERENCES `library_organizer_audits` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_organizer_field_locks` (
  `owner_id` VARCHAR(160) NOT NULL,
  `entry_id` VARCHAR(160) NOT NULL,
  `field` VARCHAR(160) NOT NULL,
  PRIMARY KEY (`owner_id`, `entry_id`, `field`),
  FOREIGN KEY (`entry_id`) REFERENCES `shelf_entries` (`id`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_organizer_catalog_editions` (
  `edition_id` VARCHAR(160) NOT NULL,
  `title_key` VARCHAR(160) NOT NULL,
  `data` LONGTEXT NOT NULL,
  KEY (`title_key`),
  PRIMARY KEY (`edition_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_organizer_catalog_isbns` (
  `isbn` VARCHAR(160) NOT NULL,
  `edition_id` VARCHAR(160) NOT NULL,
  PRIMARY KEY (`isbn`, `edition_id`),
  FOREIGN KEY (`edition_id`) REFERENCES `library_organizer_catalog_editions` (`edition_id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `library_organizer_revoked_sources` (
  `owner_id` VARCHAR(160) NOT NULL,
  `url` VARCHAR(512) NOT NULL,
  `revoked_at` BIGINT NOT NULL,
  PRIMARY KEY (`owner_id`, `url`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `series_connections` (
  `owner_id` VARCHAR(160) NOT NULL,
  `origin` VARCHAR(160) NOT NULL,
  `credential` LONGTEXT NOT NULL,
  PRIMARY KEY (`owner_id`, `origin`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `private_series` (
  `id` VARCHAR(160) NOT NULL,
  `owner_id` VARCHAR(160) NOT NULL,
  `origin` VARCHAR(160) NOT NULL,
  `folder` VARCHAR(160) NOT NULL,
  `title` LONGTEXT NOT NULL,
  `author` LONGTEXT NOT NULL,
  `revision` BIGINT NOT NULL,
  `scan_id` LONGTEXT NOT NULL,
  `commit_id` LONGTEXT NOT NULL,
  `updated_at` BIGINT NOT NULL,
  UNIQUE KEY (`owner_id`, `origin`, `folder`),
  PRIMARY KEY (`id`),
  FOREIGN KEY (`owner_id`,`origin`) REFERENCES `series_connections` (`owner_id`,`origin`) ON DELETE CASCADE,
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `series_chapters` (
  `id` VARCHAR(160) NOT NULL,
  `series_id` VARCHAR(160) NOT NULL,
  `title` VARCHAR(160) NOT NULL,
  `number` BIGINT,
  `is_split` BIGINT NOT NULL,
  KEY (`series_id`, `number`, `title`),
  PRIMARY KEY (`id`),
  FOREIGN KEY (`series_id`) REFERENCES `private_series` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `series_media` (
  `chapter_id` VARCHAR(160) NOT NULL,
  `kind` VARCHAR(160) NOT NULL,
  `path` LONGTEXT NOT NULL,
  `bytes` BIGINT NOT NULL,
  `stamp` LONGTEXT,
  `available` BIGINT NOT NULL,
  PRIMARY KEY (`chapter_id`, `kind`),
  FOREIGN KEY (`chapter_id`) REFERENCES `series_chapters` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `series_progress` (
  `chapter_id` VARCHAR(160) NOT NULL,
  `kind` VARCHAR(160) NOT NULL,
  `position` DOUBLE NOT NULL,
  `complete` BIGINT NOT NULL,
  `revision` BIGINT NOT NULL,
  PRIMARY KEY (`chapter_id`, `kind`),
  FOREIGN KEY (`chapter_id`,`kind`) REFERENCES `series_media` (`chapter_id`,`kind`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `series_scan_previews` (
  `owner_id` VARCHAR(160) NOT NULL,
  `id` VARCHAR(160) NOT NULL,
  `payload` LONGTEXT NOT NULL,
  `credential` LONGTEXT NOT NULL,
  `expires_at` BIGINT NOT NULL,
  UNIQUE KEY (`id`),
  PRIMARY KEY (`owner_id`),
  FOREIGN KEY (`owner_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;
