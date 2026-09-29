/** A timed-out mutation remains uncertain; its exact sequence is retried. */
export function boundedFetch(input:RequestInfo|URL,init?:RequestInit,timeoutMs=10_000):Promise<Response>{
 const caller=init?.signal||(input instanceof Request?input.signal:undefined);
 const timeout=AbortSignal.timeout(timeoutMs);
 return fetch(input,{...init,signal:caller?AbortSignal.any([caller,timeout]):timeout});
}
