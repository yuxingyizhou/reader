CREATE TABLE IF NOT EXISTS library_profile_avatars (
 owner_id TEXT PRIMARY KEY REFERENCES library_profiles(owner_id) ON DELETE CASCADE,
 avatar_data TEXT NOT NULL
);
