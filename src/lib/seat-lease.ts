import type {Snapshot} from './types';
export function liveSeats(snapshot:Snapshot,receivedAt:number,now:number){
 const serverTime=Date.parse(snapshot.serverNow)+Math.max(0,now-receivedAt);
 return snapshot.seats.filter(seat=>Date.parse(seat.leaseUntil)>serverTime);
}
