export class DomainError extends Error{
 constructor(public code:string,public status=400,public retryable=false){super(code);}
}
export function fail(code:string,status=400,retryable=false):never{throw new DomainError(code,status,retryable);}
export function mapError(error:unknown):DomainError{
 if(error instanceof DomainError)return error;
 const message=error instanceof Error?error.message:'';
 if(/\bUNAUTHENTICATED\b.*(?:SQLITE_CONSTRAINT|constraint failed)|(?:D1_ERROR|SQLITE_CONSTRAINT).*\bUNAUTHENTICATED\b/.test(message))return new DomainError('UNAUTHENTICATED',401);
 if(/^[A-Z][A-Z_]{2,50}$/.test(message)){
  const status=['FORBIDDEN','INVITE_INVALID','ORIGIN_REJECTED','AUTH_METHOD_DISABLED','LOGIN_REQUIRED'].includes(message)?403:message==='PAYLOAD_TOO_LARGE'?413:message==='UNAUTHENTICATED'?401:['RATE_LIMITED','JEV_DAILY_LIMIT','JEV_RATE_LIMITED'].includes(message)?429:['ROOM_NOT_FOUND','BOOK_NOT_FOUND','NOT_FOUND','UNKNOWN_METHOD'].includes(message)?404:['REVISION_CONFLICT','ORGANIZER_PILOT_REQUIRED','ORGANIZER_PILOT_SAMPLE','ORGANIZER_PROPOSAL','ORGANIZER_KEY_REQUIRED','JEV_REVOKED','CANNOT_CHANGE_SELF','ACTIVE_READING','ACTIVE_VISIT_EXISTS','STALE_EPOCH','STALE_SEQ','SEQ_GAP','SEQ_CONFLICT','ROOM_FULL','SEAT_TAKEN','VISIT_ENDED','AUTH_CHANGE_IN_PROGRESS','AUTH_CHANGE_EXPIRED','BOOTSTRAP_CLOSED','LIBRARY_FULL','UPLOAD_EXPIRED','UPLOAD_CONFLICT'].includes(message)?409:['BUSY','SERVICE_UNAVAILABLE','READER_STORAGE_UNCONFIGURED','SEMANTIC_SEARCH_UNCONFIGURED','JEV_ENCRYPTION_UNAVAILABLE','JEV_UPSTREAM_UNAVAILABLE','JEV_UPSTREAM_INVALID','JEV_TIMEOUT'].includes(message)?503:message==='JEV_KEY_REJECTED'?502:400;
  return new DomainError(message,status,['BUSY','SERVICE_UNAVAILABLE','VERSION_CONFLICT','AUTH_CHANGE_IN_PROGRESS','AUTH_CHANGE_EXPIRED'].includes(message));
 }
 if(message.includes('VERSION_CONFLICT'))return new DomainError('VERSION_CONFLICT',409,true);
 if(/limit|quota|too many|overload/i.test(message))return new DomainError('BUSY',503,true);
 return new DomainError('SERVICE_UNAVAILABLE',503,true);
}
export function json(value:unknown,status=200):Response{return Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});}
export function errorResponse(error:unknown):Response{const e=mapError(error);return json({error:{code:e.code,message:e.code,retryable:e.retryable}},e.status);}
