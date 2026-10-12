-- Six seats replace the retired ten-seat option. Do not interrupt live readers
-- seated above six: runtime retirement will convert that room once they leave.
UPDATE rooms SET capacity=6
WHERE capacity=10 AND NOT EXISTS (
 SELECT 1 FROM reading_visits v WHERE v.room_id=rooms.id AND v.seat_no>6
 AND v.ended_at IS NULL AND v.lease_until>unixepoch('now')*1000
);
