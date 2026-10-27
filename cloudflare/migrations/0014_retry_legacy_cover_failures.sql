-- Retry pre-fix failures once, now that legitimate provider CDN redirects work.
-- Ready and intentionally deleted covers are unaffected.
UPDATE book_covers SET state='queued',attempts=0,retry_at=0,last_error=NULL
WHERE state='failed' AND last_error='COVER_DOWNLOAD_FAILED';
